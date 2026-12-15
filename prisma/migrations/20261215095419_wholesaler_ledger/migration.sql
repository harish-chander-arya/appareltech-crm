-- CreateTable
CREATE TABLE "Wholesaler" (
    "id" TEXT NOT NULL,
    "wholesalerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mobile" TEXT,
    "address" TEXT,
    "salesperson" TEXT NOT NULL,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Wholesaler_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WholesalerDispatch" (
    "id" TEXT NOT NULL,
    "dispatchId" TEXT NOT NULL,
    "wholesalerId" TEXT NOT NULL,
    "dispatchDate" TIMESTAMP(3) NOT NULL,
    "invoiceNumber" TEXT,
    "description" TEXT NOT NULL,
    "totalAmount" DECIMAL(14,2) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WholesalerDispatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WholesalerPayment" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "wholesalerId" TEXT NOT NULL,
    "paymentDate" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "paymentMode" TEXT,
    "reference" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WholesalerPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WholesalerPaymentAllocation" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "dispatchId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WholesalerPaymentAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Wholesaler_wholesalerId_key" ON "Wholesaler"("wholesalerId");

-- CreateIndex
CREATE INDEX "Wholesaler_salesperson_active_idx" ON "Wholesaler"("salesperson", "active");

-- CreateIndex
CREATE INDEX "Wholesaler_name_idx" ON "Wholesaler"("name");

-- CreateIndex
CREATE UNIQUE INDEX "WholesalerDispatch_dispatchId_key" ON "WholesalerDispatch"("dispatchId");

-- CreateIndex
CREATE INDEX "WholesalerDispatch_wholesalerId_dispatchDate_createdAt_idx" ON "WholesalerDispatch"("wholesalerId", "dispatchDate", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WholesalerPayment_paymentId_key" ON "WholesalerPayment"("paymentId");

-- CreateIndex
CREATE INDEX "WholesalerPayment_wholesalerId_paymentDate_createdAt_idx" ON "WholesalerPayment"("wholesalerId", "paymentDate", "createdAt");

-- CreateIndex
CREATE INDEX "WholesalerPaymentAllocation_paymentId_idx" ON "WholesalerPaymentAllocation"("paymentId");

-- CreateIndex
CREATE INDEX "WholesalerPaymentAllocation_dispatchId_idx" ON "WholesalerPaymentAllocation"("dispatchId");

-- AddForeignKey
ALTER TABLE "WholesalerDispatch" ADD CONSTRAINT "WholesalerDispatch_wholesalerId_fkey" FOREIGN KEY ("wholesalerId") REFERENCES "Wholesaler"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WholesalerPayment" ADD CONSTRAINT "WholesalerPayment_wholesalerId_fkey" FOREIGN KEY ("wholesalerId") REFERENCES "Wholesaler"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WholesalerPaymentAllocation" ADD CONSTRAINT "WholesalerPaymentAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "WholesalerPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WholesalerPaymentAllocation" ADD CONSTRAINT "WholesalerPaymentAllocation_dispatchId_fkey" FOREIGN KEY ("dispatchId") REFERENCES "WholesalerDispatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
