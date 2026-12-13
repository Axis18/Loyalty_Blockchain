
const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("LoyaltyPoint", function () {
  let loyalty;
  let admin;
  let merchant;
  let customer;
  let customer2;

  beforeEach(async function () {
    [admin, merchant, customer, customer2] =
      await ethers.getSigners();

    const LoyaltyPoint = await ethers.getContractFactory("LoyaltyPoint");

    loyalty = await LoyaltyPoint.deploy();
    await loyalty.waitForDeployment();
  });

  async function registerCustomer() {
    await loyalty.setMerchant(merchant.address, true);

    await loyalty.connect(merchant).registerCustomer(
      customer.address,
      "C001",
      "Budi"
    );
  }

  async function giveCustomerPoints(amount = 100) {
    await loyalty.connect(merchant).earnPoint("C001", amount);
    await loyalty.approveEarn(0);
  }

  describe("Deployment", function () {
    it("Harus menetapkan admin sebagai deployer", async function () {
      expect(await loyalty.admin()).to.equal(admin.address);
    });

    it("Harus memiliki nama dan simbol NFT yang benar", async function () {
      expect(await loyalty.name()).to.equal("Loyalty Reward");
      expect(await loyalty.symbol()).to.equal("LRWD");
    });

    it("Total poin awal harus nol", async function () {
      expect(await loyalty.totalPointSupply()).to.equal(0);
    });
  });

  describe("Merchant", function () {
    it("Admin dapat mendaftarkan merchant", async function () {
      await loyalty.setMerchant(merchant.address, true);

      expect(await loyalty.merchants(merchant.address)).to.equal(true);
    });

    it("Non-admin tidak boleh mendaftarkan merchant", async function () {
      await expect(
        loyalty.connect(merchant).setMerchant(customer.address, true)
      ).to.be.revertedWith("Hanya admin");
    });
  });

  describe("Customer", function () {
    beforeEach(async function () {
      await registerCustomer();
    });

    it("Merchant dapat mendaftarkan customer", async function () {
      const data = await loyalty.getCustomer(customer.address);

      expect(data.id).to.equal("C001");
      expect(data.nama).to.equal("Budi");
      expect(data.saldo).to.equal(0);
      expect(data.terdaftar).to.equal(true);
    });

    it("Non-merchant tidak boleh mendaftarkan customer", async function () {
      await expect(
        loyalty.connect(customer2).registerCustomer(
          customer2.address,
          "C002",
          "Andi"
        )
      ).to.be.revertedWith("Merchant tidak terdaftar");
    });
  });

  describe("Earn Point", function () {
    beforeEach(async function () {
      await registerCustomer();
    });

    it("Merchant dapat mengajukan poin", async function () {
      await loyalty.connect(merchant).earnPoint("C001", 100);

      expect(await loyalty.getTransactionCount()).to.equal(1);

      const txn = await loyalty.getTransaction(0);

      expect(txn.customerId).to.equal("C001");
      expect(txn.poin).to.equal(100);
      expect(txn.status).to.equal(0); // PENDING
    });

    it("Pengajuan poin harus lebih dari nol", async function () {
      await expect(
        loyalty.connect(merchant).earnPoint("C001", 0)
      ).to.be.revertedWith("Poin harus lebih dari 0");
    });

    it("Admin dapat menyetujui pengajuan poin", async function () {
      await loyalty.connect(merchant).earnPoint("C001", 100);
      await loyalty.approveEarn(0);

      const data = await loyalty.getCustomer(customer.address);

      expect(data.saldo).to.equal(100);
      expect(await loyalty.totalPointSupply()).to.equal(100);
    });

    it("Saldo tidak bertambah sebelum disetujui", async function () {
      await loyalty.connect(merchant).earnPoint("C001", 100);

      const data = await loyalty.getCustomer(customer.address);

      expect(data.saldo).to.equal(0);
    });

    it("Pengajuan yang sudah disetujui tidak dapat disetujui ulang", async function () {
      await loyalty.connect(merchant).earnPoint("C001", 100);
      await loyalty.approveEarn(0);

      await expect(
        loyalty.approveEarn(0)
      ).to.be.revertedWith("Status tidak valid");
    });
  });

  // =====================================================
  // D1 - BATAS MAKSIMUM POIN PER TRANSAKSI
  // =====================================================

  describe("D1 - Maximum Point Per Transaction", function () {
    beforeEach(async function () {
      await registerCustomer();
    });

    it("Harus memiliki batas maksimum 10.000 poin", async function () {
      expect(await loyalty.MAX_POIN_PER_TX()).to.equal(10000);
    });

    it("Pengajuan 10.000 poin harus berhasil", async function () {
      await loyalty.connect(merchant).earnPoint("C001", 10000);

      const txn = await loyalty.getTransaction(0);

      expect(txn.poin).to.equal(10000);
      expect(txn.status).to.equal(0);
    });

    it("Pengajuan lebih dari 10.000 poin harus ditolak", async function () {
      await expect(
        loyalty.connect(merchant).earnPoint("C001", 10001)
      ).to.be.revertedWith("Poin melebihi batas maksimum");
    });
  });

  // =====================================================
  // S3 - PENUKARAN REWARD MEMERLUKAN PERSETUJUAN CUSTOMER
  // =====================================================

  describe("S3 - Customer Approval Redeem", function () {
    let rewardId;

    beforeEach(async function () {
      await registerCustomer();

      // Customer kedua untuk pengujian akses
      await loyalty.connect(merchant).registerCustomer(
        customer2.address,
        "C002",
        "Andi"
      );

      // Berikan saldo 100 poin kepada customer pertama
      await giveCustomerPoints(100);

      // Admin menambahkan reward seharga 50 poin
      await loyalty.addReward(
        "Voucher Belanja",
        "Voucher senilai reward",
        50
      );

      rewardId = 1;
    });

    it("Merchant dapat mengajukan penukaran reward", async function () {
      await loyalty.connect(merchant).redeemCatalogReward(
        "C001",
        rewardId
      );

      const txn = await loyalty.getTransaction(1);

      expect(txn.customerId).to.equal("C001");
      expect(txn.poin).to.equal(50);
      expect(txn.status).to.equal(4); // REDEEM_PENDING
      expect(txn.reward).to.equal("Voucher Belanja");
    });

    it("Saldo tidak berkurang sebelum customer menyetujui", async function () {
      await loyalty.connect(merchant).redeemCatalogReward(
        "C001",
        rewardId
      );

      const data = await loyalty.getCustomer(customer.address);

      expect(data.saldo).to.equal(100);
      expect(await loyalty.totalPointSupply()).to.equal(100);
    });

    it("Merchant tidak boleh menyetujui penukaran reward", async function () {
      await loyalty.connect(merchant).redeemCatalogReward(
        "C001",
        rewardId
      );

      await expect(
        loyalty.connect(merchant).approveRedeem(1)
      ).to.be.revertedWith("Hanya customer terkait");
    });

    it("Customer lain tidak boleh menyetujui penukaran", async function () {
      await loyalty.connect(merchant).redeemCatalogReward(
        "C001",
        rewardId
      );

      await expect(
        loyalty.connect(customer2).approveRedeem(1)
      ).to.be.revertedWith("Hanya customer terkait");
    });

    it("Customer terkait dapat menyetujui penukaran reward", async function () {
      await loyalty.connect(merchant).redeemCatalogReward(
        "C001",
        rewardId
      );

      await loyalty.connect(customer).approveRedeem(1);

      const data = await loyalty.getCustomer(customer.address);
      const txn = await loyalty.getTransaction(1);

      expect(data.saldo).to.equal(50);
      expect(await loyalty.totalPointSupply()).to.equal(50);
      expect(txn.status).to.equal(2); // REDEEMED
    });

    it("NFT harus diterbitkan setelah customer menyetujui", async function () {
      await loyalty.connect(merchant).redeemCatalogReward(
        "C001",
        rewardId
      );

      // Sebelum persetujuan, NFT belum tersedia
      await expect(
        loyalty.ownerOf(1)
      ).to.be.reverted;

      // Customer menyetujui penukaran
      await loyalty.connect(customer).approveRedeem(1);

      // NFT harus dimiliki customer
      expect(await loyalty.ownerOf(1)).to.equal(customer.address);
      expect(await loyalty.getRewardOwner(1)).to.equal(customer.address);
    });

    it("Data NFT harus sesuai dengan reward yang ditukar", async function () {
      await loyalty.connect(merchant).redeemCatalogReward(
        "C001",
        rewardId
      );

      await loyalty.connect(customer).approveRedeem(1);

      const asset = await loyalty.getRewardAsset(1);

      expect(asset.tokenId).to.equal(1);
      expect(asset.transactionId).to.equal(1);
      expect(asset.customerId).to.equal("C001");
      expect(asset.merchant).to.equal(merchant.address);
      expect(asset.reward).to.equal("Voucher Belanja");
      expect(asset.poin).to.equal(50);
    });

    it("Penukaran yang sudah disetujui tidak dapat disetujui ulang", async function () {
      await loyalty.connect(merchant).redeemCatalogReward(
        "C001",
        rewardId
      );

      await loyalty.connect(customer).approveRedeem(1);

      await expect(
        loyalty.connect(customer).approveRedeem(1)
      ).to.be.revertedWith("Status tidak valid");
    });
  });

  // =====================================================
  // B2 - PENERBITAN NFT MENGGUNAKAN _mint
  // =====================================================

  describe("B2 - NFT Minting", function () {
    beforeEach(async function () {
      await registerCustomer();
      await giveCustomerPoints(100);

      await loyalty.addReward(
        "Voucher Belanja",
        "Voucher senilai reward",
        50
      );
    });

    it("NFT harus berhasil dicetak dan dimiliki customer", async function () {
      await loyalty.connect(merchant).redeemCatalogReward("C001", 1);

      await loyalty.connect(customer).approveRedeem(1);

      expect(await loyalty.ownerOf(1)).to.equal(customer.address);
      expect(await loyalty.balanceOf(customer.address)).to.equal(1);
    });

    it("NFT tidak dapat dipindahtangankan", async function () {
      await loyalty.connect(merchant).redeemCatalogReward("C001", 1);

      await loyalty.connect(customer).approveRedeem(1);

      await expect(
        loyalty.connect(customer).transferFrom(
          customer.address,
          customer2.address,
          1
        )
      ).to.be.revertedWith("NFT tidak dapat dipindahtangankan");
    });
  });

  // =====================================================
  // F2 - PAGINATION REWARD DAN RIWAYAT TRANSAKSI
  // =====================================================

  describe("F2 - Pagination", function () {
    beforeEach(async function () {
      await registerCustomer();
    });

    describe("Reward Pagination", function () {
      beforeEach(async function () {
        await loyalty.addReward("Reward A", "Deskripsi A", 10);
        await loyalty.addReward("Reward B", "Deskripsi B", 20);
        await loyalty.addReward("Reward C", "Deskripsi C", 30);
      });

      it("Harus mengambil reward sesuai offset dan limit", async function () {
        const page = await loyalty.getRewardsPaged(0, 2);

        expect(page.length).to.equal(2);
        expect(page[0].nama).to.equal("Reward A");
        expect(page[1].nama).to.equal("Reward B");
      });

      it("Harus mengambil halaman reward berikutnya", async function () {
        const page = await loyalty.getRewardsPaged(2, 2);

        expect(page.length).to.equal(1);
        expect(page[0].nama).to.equal("Reward C");
      });

      it("Harus mengembalikan array kosong jika offset melewati jumlah reward", async function () {
        const page = await loyalty.getRewardsPaged(10, 2);

        expect(page.length).to.equal(0);
      });

      it("Limit reward tidak boleh nol", async function () {
        await expect(
          loyalty.getRewardsPaged(0, 0)
        ).to.be.revertedWith("Limit halaman tidak valid");
      });

      it("Limit reward tidak boleh melebihi 50", async function () {
        await expect(
          loyalty.getRewardsPaged(0, 51)
        ).to.be.revertedWith("Limit halaman tidak valid");
      });
    });

    describe("Transaction History Pagination", function () {
      beforeEach(async function () {
        await loyalty.connect(merchant).earnPoint("C001", 100);
        await loyalty.connect(merchant).earnPoint("C001", 200);
        await loyalty.connect(merchant).earnPoint("C001", 300);
      });

      it("Harus mengambil riwayat transaksi sesuai offset dan limit", async function () {
        const page = await loyalty.getHistoryPaged("C001", 0, 2);

        expect(page.length).to.equal(2);
        expect(page[0].poin).to.equal(100);
        expect(page[1].poin).to.equal(200);
      });

      it("Harus mengambil halaman riwayat berikutnya", async function () {
        const page = await loyalty.getHistoryPaged("C001", 2, 2);

        expect(page.length).to.equal(1);
        expect(page[0].poin).to.equal(300);
      });

      it("Harus mengembalikan array kosong jika offset melewati jumlah transaksi", async function () {
        const page = await loyalty.getHistoryPaged("C001", 10, 2);

        expect(page.length).to.equal(0);
      });

      it("Limit riwayat tidak boleh nol", async function () {
        await expect(
          loyalty.getHistoryPaged("C001", 0, 0)
        ).to.be.revertedWith("Limit halaman tidak valid");
      });

      it("Limit riwayat tidak boleh melebihi 50", async function () {
        await expect(
          loyalty.getHistoryPaged("C001", 0, 51)
        ).to.be.revertedWith("Limit halaman tidak valid");
      });
    });
  });
});
