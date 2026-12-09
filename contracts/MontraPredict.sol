// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// Yes/No markets on a token's price, paid in the network's native coin (HYPE on Elysium).
///
/// How a market pays: everyone stakes on Yes or on No before the market closes. When the
/// price is in, the side that was right gets its own stakes back and shares the other
/// side's pool in proportion to what each person staked, less a fee on that other pool.
/// If one side has no stakes at all, the market is cancelled and everyone is refunded.
///
/// Who is trusted: the operator creates markets and reports the final price, so the
/// operator decides which side wins. The operator and the owner can never take stakes
/// out; the owner can only collect the fees. If a market is not settled within 7 days of
/// its price time, anyone can cancel it so that stakes are refunded.
contract MontraPredict {
    uint8 public constant OPEN = 0;
    uint8 public constant YES = 1;
    uint8 public constant NO = 2;
    uint8 public constant CANCELLED = 3;

    uint256 public constant MIN_BET = 0.001 ether;
    uint256 public constant MAX_FEE_BPS = 500;      // 5%
    uint256 public constant RESCUE_DELAY = 7 days;

    struct Market {
        address token;        // the token the question is about (for display)
        uint64 closeTime;     // no stakes from this time on
        uint64 resolveTime;   // the price is taken at this time
        uint8 state;          // OPEN, YES, NO or CANCELLED
        uint256 strike;       // Yes wins if the final price is above this (USD, 18 decimals)
        uint256 finalPrice;   // the reported price (USD, 18 decimals)
        uint256 yesPool;
        uint256 noPool;
        uint256 prize;        // what the winning side shares, on top of its own stakes
        string question;
    }

    address public owner;
    address public operator;
    uint256 public feeBps;
    uint256 public fees;      // collected and not yet withdrawn
    uint256 public count;     // number of markets; ids run from 0 to count - 1
    bool private locked;

    mapping(uint256 => Market) private markets;
    mapping(uint256 => mapping(address => uint256)) public yesStake;
    mapping(uint256 => mapping(address => uint256)) public noStake;
    mapping(uint256 => mapping(address => bool)) public claimed;

    event Created(uint256 indexed id, address indexed token, uint256 strike, uint256 closeTime, uint256 resolveTime, string question);
    event Staked(uint256 indexed id, address indexed user, bool yes, uint256 amount);
    event Resolved(uint256 indexed id, uint8 state, uint256 finalPrice);
    event Cancelled(uint256 indexed id);
    event Claimed(uint256 indexed id, address indexed user, uint256 amount);

    modifier onlyOwner() { require(msg.sender == owner, "owner only"); _; }
    modifier onlyOperator() { require(msg.sender == operator, "operator only"); _; }
    modifier nonReentrant() { require(!locked, "busy"); locked = true; _; locked = false; }

    constructor() {
        owner = msg.sender;
        operator = msg.sender;
        feeBps = 200;         // 2% of the losing pool
    }

    // ---- markets ----

    function create(address token, uint256 strike, uint64 closeTime, uint64 resolveTime, string calldata question)
        external onlyOperator returns (uint256 id)
    {
        require(strike > 0, "strike");
        require(closeTime > block.timestamp, "close time");
        require(resolveTime >= closeTime, "resolve time");
        require(bytes(question).length > 0 && bytes(question).length <= 200, "question");
        id = count;
        count = id + 1;
        Market storage m = markets[id];
        m.token = token;
        m.strike = strike;
        m.closeTime = closeTime;
        m.resolveTime = resolveTime;
        m.question = question;
        emit Created(id, token, strike, closeTime, resolveTime, question);
    }

    function stake(uint256 id, bool yes) external payable {
        require(id < count, "no market");
        Market storage m = markets[id];
        require(m.state == OPEN, "not open");
        require(block.timestamp < m.closeTime, "closed");
        require(msg.value >= MIN_BET, "too small");
        if (yes) {
            m.yesPool += msg.value;
            yesStake[id][msg.sender] += msg.value;
        } else {
            m.noPool += msg.value;
            noStake[id][msg.sender] += msg.value;
        }
        emit Staked(id, msg.sender, yes, msg.value);
    }

    /// The operator reports the price at the market's price time. Yes wins if it is above the strike.
    function resolve(uint256 id, uint256 price) external onlyOperator {
        require(id < count, "no market");
        Market storage m = markets[id];
        require(m.state == OPEN, "not open");
        require(block.timestamp >= m.resolveTime, "too early");
        m.finalPrice = price;
        bool yesWins = price > m.strike;
        uint256 lose = yesWins ? m.noPool : m.yesPool;
        uint256 win = yesWins ? m.yesPool : m.noPool;
        if (win == 0 || lose == 0) {
            m.state = CANCELLED;
            emit Cancelled(id);
            return;
        }
        uint256 fee = (lose * feeBps) / 10000;
        fees += fee;
        m.prize = lose - fee;
        m.state = yesWins ? YES : NO;
        emit Resolved(id, m.state, price);
    }

    /// The operator can cancel an open market. Anyone can, once it is 7 days past its price time.
    function cancel(uint256 id) external {
        require(id < count, "no market");
        Market storage m = markets[id];
        require(m.state == OPEN, "not open");
        require(msg.sender == operator || block.timestamp > uint256(m.resolveTime) + RESCUE_DELAY, "not allowed");
        m.state = CANCELLED;
        emit Cancelled(id);
    }

    function claimable(uint256 id, address user) public view returns (uint256 amount) {
        if (id >= count || claimed[id][user]) return 0;
        Market storage m = markets[id];
        if (m.state == CANCELLED) return yesStake[id][user] + noStake[id][user];
        if (m.state == YES) {
            uint256 s = yesStake[id][user];
            return s == 0 ? 0 : s + (s * m.prize) / m.yesPool;
        }
        if (m.state == NO) {
            uint256 s = noStake[id][user];
            return s == 0 ? 0 : s + (s * m.prize) / m.noPool;
        }
        return 0;
    }

    function claim(uint256 id) external nonReentrant {
        uint256 amount = claimable(id, msg.sender);
        require(amount > 0, "nothing to claim");
        claimed[id][msg.sender] = true;
        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        require(ok, "transfer failed");
        emit Claimed(id, msg.sender, amount);
    }

    // ---- reading ----

    function info(uint256 id) external view returns (
        address token, uint256 strike, uint256 closeTime, uint256 resolveTime, uint256 state,
        uint256 yesPool, uint256 noPool, uint256 finalPrice, uint256 prize
    ) {
        require(id < count, "no market");
        Market storage m = markets[id];
        return (m.token, m.strike, m.closeTime, m.resolveTime, m.state, m.yesPool, m.noPool, m.finalPrice, m.prize);
    }

    function questionOf(uint256 id) external view returns (string memory) {
        require(id < count, "no market");
        return markets[id].question;
    }

    function stakesOf(uint256 id, address user) external view returns (uint256 yes, uint256 no, bool hasClaimed, uint256 canClaim) {
        return (yesStake[id][user], noStake[id][user], claimed[id][user], claimable(id, user));
    }

    // ---- owner ----

    function setOperator(address next) external onlyOwner { require(next != address(0), "zero"); operator = next; }
    function setFee(uint256 bps) external onlyOwner { require(bps <= MAX_FEE_BPS, "fee too high"); feeBps = bps; }
    function transferOwnership(address next) external onlyOwner { require(next != address(0), "zero"); owner = next; }

    function withdrawFees(address payable to) external onlyOwner nonReentrant {
        uint256 amount = fees;
        require(amount > 0, "no fees");
        fees = 0;
        (bool ok, ) = to.call{value: amount}("");
        require(ok, "transfer failed");
    }
}
