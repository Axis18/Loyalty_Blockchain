// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// #experimental SMTChecker
pragma experimental SMTChecker;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";

contract LoyaltyPoint is ERC721 {
    address public admin;

    uint256 public constant MAX_POIN_PER_TX = 10000;
    uint256 public constant MAX_PAGE_SIZE = 50;
    // CONSTRUCTOR <>

    constructor()
        ERC721("Loyalty Reward", "LRWD")
    {
        admin = msg.sender;
    }

    // STATUS TRANSAKSI <>

    enum Status {
        PENDING,
        EARNED,
        REDEEMED,
        REJECTED,
        REDEEM_PENDING
    }

    // DATA <>

    // Data katalog reward yang disimpan langsung di blockchain
    struct RewardCatalog {
        uint256 id;
        string nama;
        string deskripsi;
        uint256 hargaPoin;
        bool aktif;
    }

    // Data customer <>
    struct Customer {
        string id;
        string nama;
        uint256 saldo;
        bool terdaftar;
        address registeredBy; // merchant tempat customer mendaftar
    }

    // Data transaksi <>
    // earn   -> merchant = merchant yang mengajukan poin
    // redeem -> merchant = merchant tempat poin ditukar
    struct Transaction {
        uint256 id;
        string customerId;
        address merchant;
        uint256 poin;
        Status status;
        string reward;
        uint256 timestamp;
    }

    // Data aset NFT (reward hasil redeem) <>
    struct RewardAsset {
        uint256 tokenId;
        uint256 transactionId;
        string customerId;
        address merchant; // merchant tempat reward ditukar
        string reward;
        uint256 poin;
        uint256 redeemedAt;
    }

    // VARIABLE <>

    mapping(address => Customer) public customers;
    mapping(string => address) public customerById;
    mapping(address => bool) public merchants;
    
    // Total seluruh poin yang sedang dimiliki customer
    uint256 public totalPointSupply;

    // Array wallet diperlukan agar daftar customer dapat dibaca oleh aplikasi.
    address[] private customerWallets;

    // Katalog reward on-chain. Reward dinonaktifkan dengan aktif=false,
    // bukan dihapus, agar data katalog tetap dapat diaudit.
    mapping(uint256 => RewardCatalog) public rewardCatalog;
    uint256[] private rewardIds;
    uint256 public nextRewardId = 1;

    Transaction[] private transactions;
    mapping(string => uint256[]) private customerHistory;
    mapping(uint256 => uint256) public pendingRewardId;

    uint256 public nextTransactionId;

    // Token ID otomatis: mint pertama = 1, kedua = 2, dst
    uint256 private nextTokenId = 1;

    // Token ID -> Data reward <>
    mapping(uint256 => RewardAsset) public rewards;

    // EVENTS <>

    event CustomerRegistered(address indexed wallet, string id, address indexed merchant);
    event MerchantUpdated(address indexed merchant, bool active);
    event EarnRequested(uint256 indexed transactionId, string customerId, uint256 poin);
    event TransactionApproved(uint256 indexed transactionId);
    event TransactionRejected(uint256 indexed transactionId);
    event PointRedeemed(uint256 indexed transactionId, string customerId, uint256 poin, address indexed merchant);
    event RewardMinted(uint256 indexed tokenId, address indexed owner, string reward);
    event RewardAdded(uint256 indexed rewardId, string nama, uint256 hargaPoin);
    event RewardUpdated(uint256 indexed rewardId, uint256 hargaPoin, bool aktif);
    event RedeemRequested(uint256 indexed transactionId, string customerId, uint256 indexed rewardId, uint256 poin, address indexed merchant
);

    // MODIFIER <>

    modifier onlyAdmin() {
        require(msg.sender == admin, "Hanya admin");
        _;
    }

    modifier onlyMerchant() {
        require(merchants[msg.sender], "Merchant tidak terdaftar");
        _;
    }

    // 1. ADMIN SET MERCHANT <>

    function setMerchant(
        address merchant,
        bool active
    ) external onlyAdmin {
        require(merchant != address(0), "Alamat tidak valid");

        merchants[merchant] = active;

        emit MerchantUpdated(merchant, active);
    }

    // 2. MERCHANT MENDAFTARKAN CUSTOMER (DI KASIR) <>

    function registerCustomer(
        address wallet,
        string calldata id,
        string calldata nama
    ) external onlyMerchant {
        require(wallet != address(0), "Alamat wallet tidak valid");
        require(bytes(id).length > 0, "ID kosong");
        require(bytes(nama).length > 0, "Nama kosong");
        require(!customers[wallet].terdaftar, "Wallet sudah terdaftar");
        require(customerById[id] == address(0), "ID sudah digunakan");

        customers[wallet] = Customer({
            id: id,
            nama: nama,
            saldo: 0,
            terdaftar: true,
            registeredBy: msg.sender
        });

        customerById[id] = wallet;
        customerWallets.push(wallet);

        emit CustomerRegistered(wallet, id, msg.sender);
    }

    // 3. MERCHANT MENGAJUKAN EARN POINT <>

    function earnPoint(
        string calldata customerId,
        uint256 poin
    ) external onlyMerchant returns (uint256) {
        require(poin > 0, "Poin harus lebih dari 0");
        require(poin <= MAX_POIN_PER_TX, "Poin melebihi batas maksimum");

        address wallet = customerById[customerId];
        require(wallet != address(0), "Customer tidak ditemukan");

        uint256 txId = nextTransactionId++;

        transactions.push(Transaction({
            id: txId,
            customerId: customerId,
            merchant: msg.sender,
            poin: poin,
            status: Status.PENDING,
            reward: "",
            timestamp: block.timestamp
        }));

        customerHistory[customerId].push(txId);

        emit EarnRequested(txId, customerId, poin);

        return txId;
    }
    
    // 4. ADMIN MENYETUJUI EARN POINT <>

    function approveEarn(
        uint256 txId
    ) external onlyAdmin {
        require(txId < transactions.length, "Transaksi tidak ditemukan");

        Transaction storage txn = transactions[txId];

        require(txn.status == Status.PENDING, "Status tidak valid");

        address wallet = customerById[txn.customerId];
        require(wallet != address(0), "Customer tidak ditemukan");

        customers[wallet].saldo += txn.poin;
        totalPointSupply += txn.poin;

        txn.status = Status.EARNED;

        // Invariansi: saldo customer tidak boleh melebihi
        // total poin yang beredar
        assert(customers[wallet].saldo <= totalPointSupply);

        emit TransactionApproved(txId);
    }

    // 5. ADMIN MENOLAK EARN POINT <>

    function rejectEarn(
        uint256 txId
    ) external onlyAdmin {
        require(txId < transactions.length, "Transaksi tidak ditemukan");

        Transaction storage txn = transactions[txId];

        require(txn.status == Status.PENDING, "Status tidak valid");

        txn.status = Status.REJECTED;

        emit TransactionRejected(txId);
    }

    // 6. MERCHANT MENUKAR POIN CUSTOMER + MINT NFT <>
    // Poin bisa ditukar di merchant mana pun (saldo berlaku lintas merchant)

    // Menukar reward berdasarkan item yang dipilih dari katalog on-chain.
   
    function redeemCatalogReward(
        string calldata customerId,
        uint256 rewardId
    ) external onlyMerchant returns (uint256 txId) {

        address wallet = customerById[customerId];

        require(wallet != address(0), "Customer tidak ditemukan");
        require(
            rewardId > 0 && rewardId < nextRewardId,
            "Reward tidak ditemukan"
        );

        RewardCatalog storage item = rewardCatalog[rewardId];

        require(item.aktif, "Reward tidak aktif");
        require(
            customers[wallet].saldo >= item.hargaPoin,
            "Saldo poin tidak cukup"
        );

        txId = nextTransactionId++;

        transactions.push(Transaction({
            id: txId,
            customerId: customerId,
            merchant: msg.sender,
            poin: item.hargaPoin,
            status: Status.REDEEM_PENDING,
            reward: item.nama,
            timestamp: block.timestamp
        }));

        customerHistory[customerId].push(txId);
        pendingRewardId[txId] = rewardId;

        emit RedeemRequested(
            txId,
            customerId,
            rewardId,
            item.hargaPoin,
            msg.sender
        );
    }


    function approveRedeem(uint256 txId) external {

        require(
            txId < transactions.length,
            "Transaksi tidak ditemukan"
        );

        Transaction storage txn = transactions[txId];

        require(
            txn.status == Status.REDEEM_PENDING,
            "Status tidak valid"
        );

        address wallet = customerById[txn.customerId];

        require(
            wallet != address(0),
            "Customer tidak ditemukan"
        );

        require(
            msg.sender == wallet,
            "Hanya customer terkait"
        );

        uint256 rewardId = pendingRewardId[txId];

        require(
            rewardId > 0,
            "Reward tidak ditemukan"
        );

        RewardCatalog storage item = rewardCatalog[rewardId];

        require(item.aktif, "Reward tidak aktif");

        require(
            item.hargaPoin == txn.poin,
            "Harga reward berubah"
        );

        require(
            customers[wallet].saldo >= txn.poin,
            "Saldo poin tidak cukup"
        );

        // Kurangi saldo setelah persetujuan customer
        customers[wallet].saldo -= txn.poin;
        totalPointSupply -= txn.poin;

        txn.status = Status.REDEEMED;

        delete pendingRewardId[txId];

        assert(
            customers[wallet].saldo <= totalPointSupply
        );

        uint256 tokenId = _mintReward(
            wallet,
            txn.merchant,
            txn.customerId,
            txId,
            txn.poin,
            txn.reward
        );

        emit PointRedeemed(
            txId,
            txn.customerId,
            txn.poin,
            txn.merchant
        );

        emit RewardMinted(
            tokenId,
            wallet,
            txn.reward
        );
    }

    // Mencatat transaksi redeem
    function _recordRedeem(
        string memory customerId,
        uint256 poin,
        string memory reward
    ) private returns (uint256 txId) {
        txId = nextTransactionId++;

        transactions.push(Transaction({
            id: txId,
            customerId: customerId,
            merchant: msg.sender,
            poin: poin,
            status: Status.REDEEMED,
            reward: reward,
            timestamp: block.timestamp
        }));

        customerHistory[customerId].push(txId);
    }

    // Mencetak NFT reward ke wallet customer
        function _mintReward(
        address wallet,
        address merchant,
        string memory customerId,
        uint256 txId,
        uint256 poin,
        string memory reward
    ) private returns (uint256 tokenId) {
        // Ambil Token ID, lalu siapkan Token ID berikutnya
        tokenId = nextTokenId;
        nextTokenId++;

        // Simpan data aset yang terhubung ke Token ID
        RewardAsset storage asset = rewards[tokenId];
        asset.tokenId = tokenId;
        asset.transactionId = txId;
        asset.customerId = customerId;
        asset.merchant = merchant;
        asset.reward = reward;
        asset.poin = poin;
        asset.redeemedAt = block.timestamp;

        // Mint NFT ke wallet customer
        _mint(wallet, tokenId);
    }

    // 7. ADMIN MENGELOLA KATALOG REWARD ON-CHAIN

    function addReward(
        string calldata nama,
        string calldata deskripsi,
        uint256 hargaPoin
    ) external onlyAdmin returns (uint256 rewardId) {
        require(bytes(nama).length > 0, "Nama reward kosong");
        require(hargaPoin > 0, "Harga poin harus lebih dari 0");

        rewardId = nextRewardId++;
        rewardCatalog[rewardId] = RewardCatalog({
            id: rewardId,
            nama: nama,
            deskripsi: deskripsi,
            hargaPoin: hargaPoin,
            aktif: true
        });
        rewardIds.push(rewardId);

        emit RewardAdded(rewardId, nama, hargaPoin);
    }

    function updateReward(
        uint256 rewardId,
        string calldata nama,
        string calldata deskripsi,
        uint256 hargaPoin,
        bool aktif
    ) external onlyAdmin {
        require(rewardId > 0 && rewardId < nextRewardId, "Reward tidak ditemukan");
        require(bytes(nama).length > 0, "Nama reward kosong");
        require(hargaPoin > 0, "Harga poin harus lebih dari 0");

        RewardCatalog storage item = rewardCatalog[rewardId];
        item.nama = nama;
        item.deskripsi = deskripsi;
        item.hargaPoin = hargaPoin;
        item.aktif = aktif;

        emit RewardUpdated(rewardId, hargaPoin, aktif);
    }

    function getRewardCount() external view returns (uint256) {
        return rewardIds.length;
    }

    
    function getRewardsPaged(
        uint256 offset,
        uint256 limit
    ) external view returns (RewardCatalog[] memory) {

        require(
            limit > 0 && limit <= MAX_PAGE_SIZE,
            "Limit halaman tidak valid"
        );

        uint256 length = rewardIds.length;

        if (offset >= length) {
            return new RewardCatalog[](0);
        }

        uint256 remaining = length - offset;
        uint256 count = limit < remaining ? limit : remaining;

        RewardCatalog[] memory result =
            new RewardCatalog[](count);

        for (uint256 i = 0; i < count; i++) {
            result[i] = rewardCatalog[rewardIds[offset + i]];
        }

        return result;
    }


    // 8. MEMBACA DAFTAR CUSTOMER ON-CHAIN

    function getCustomerCount() external view returns (uint256) {
        return customerWallets.length;
    }

    function getCustomerAt(uint256 index) external view returns (address) {
        require(index < customerWallets.length, "Index customer tidak valid");
        return customerWallets[index];
    }

    function getCustomer(address wallet) external view returns (Customer memory) {
        require(customers[wallet].terdaftar, "Customer tidak ditemukan");
        return customers[wallet];
    }

    // 9. MELIHAT SALDO CUSTOMER <>

    function getBalance(
        string calldata customerId
    ) external view returns (
        string memory nama,
        uint256 saldo
    ) {
        address wallet = customerById[customerId];

        require(wallet != address(0), "Customer tidak ditemukan");

        Customer storage customer = customers[wallet];

        return (customer.nama, customer.saldo);
    }

    // 10. MELIHAT JUMLAH TRANSAKSI <>

    function getTransactionCount()
        external
        view
        returns (uint256)
    {
        return transactions.length;
    }

    // 11. MELIHAT DETAIL TRANSAKSI <>

    function getTransaction(
        uint256 txId
    ) external view returns (Transaction memory) {
        require(txId < transactions.length, "Transaksi tidak ditemukan");

        return transactions[txId];
    }

    // 12. MELIHAT RIWAYAT CUSTOMER <>

    
    function getHistoryPaged(
        string calldata customerId,
        uint256 offset,
        uint256 limit
    ) external view returns (Transaction[] memory) {

        require(
            customerById[customerId] != address(0),
            "Customer tidak ditemukan"
        );

        require(
            limit > 0 && limit <= MAX_PAGE_SIZE,
            "Limit halaman tidak valid"
        );

        uint256[] storage ids = customerHistory[customerId];

        uint256 length = ids.length;

        if (offset >= length) {
            return new Transaction[](0);
        }

        uint256 remaining = length - offset;
        uint256 count = limit < remaining ? limit : remaining;

        Transaction[] memory result =
            new Transaction[](count);

        for (uint256 i = 0; i < count; i++) {
            result[i] = transactions[ids[offset + i]];
        }

        return result;
    }


    // 13. MELIHAT PEMILIK NFT REWARD <>

    function getRewardOwner(
        uint256 tokenId
    ) public view returns (address) {
        require(
            _ownerOf(tokenId) != address(0),
            "NFT tidak ditemukan"
        );

        return ownerOf(tokenId);
    }

    // 14. MELIHAT DATA ASET YANG TERHUBUNG KE TOKEN <>

    function getRewardAsset(
        uint256 tokenId
    ) external view returns (RewardAsset memory) {
        require(
            _ownerOf(tokenId) != address(0),
            "NFT tidak ditemukan"
        );

        return rewards[tokenId];
    }

    function _update(
        address to,
        uint256 tokenId,
        address auth
    ) internal override returns (address) {
        require(
            _ownerOf(tokenId) == address(0),
            "NFT tidak dapat dipindahtangankan"
        );

        return super._update(to, tokenId, auth);
    }
}