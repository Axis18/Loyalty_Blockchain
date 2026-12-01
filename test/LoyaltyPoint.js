
const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("LoyaltyPoint", function () {
  let loyalty;
  let admin;
  let merchant;
  let customer;

  beforeEach(async function () {
    [admin, merchant, customer] = await ethers.getSigners();

    const LoyaltyPoint = await ethers.getContractFactory("LoyaltyPoint");
    loyalty = await LoyaltyPoint.deploy();
    await loyalty.waitForDeployment();
  });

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
      await loyalty.setMerchant(merchant.address, true);
    });

    it("Merchant dapat mendaftarkan customer", async function () {
      await loyalty.connect(merchant).registerCustomer(
        customer.address,
        "C001",
        "Budi"
      );

      const data = await loyalty.getCustomer(customer.address);

      expect(data.id).to.equal("C001");
      expect(data.nama).to.equal("Budi");
      expect(data.saldo).to.equal(0);
      expect(data.terdaftar).to.equal(true);
    });

    it("Non-merchant tidak boleh mendaftarkan customer", async function () {
      await expect(
        loyalty.connect(customer).registerCustomer(
          customer.address,
          "C001",
          "Budi"
        )
      ).to.be.revertedWith("Merchant tidak terdaftar");
    });
  });

  describe("Earn Point", function () {
    beforeEach(async function () {
      await loyalty.setMerchant(merchant.address, true);

      await loyalty.connect(merchant).registerCustomer(
        customer.address,
        "C001",
        "Budi"
      );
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
});
