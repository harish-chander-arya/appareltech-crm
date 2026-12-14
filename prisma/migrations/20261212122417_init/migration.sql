-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "legacySalt" TEXT,
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'Active',
    "monthlyTarget" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "lastLogin" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fingerprintHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Device" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fingerprintHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "browser" TEXT,
    "os" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),
    "approvedBy" TEXT,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lead" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "dateReceived" TIMESTAMP(3),
    "customerName" TEXT NOT NULL,
    "mobile" TEXT,
    "salesperson" TEXT NOT NULL,
    "source" TEXT,
    "category" TEXT,
    "product" TEXT,
    "estValue" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "temperature" TEXT NOT NULL DEFAULT 'Warm',
    "stage" TEXT NOT NULL DEFAULT 'New Enquiry',
    "lastContacted" TIMESTAMP(3),
    "nextFollowUp" TIMESTAMP(3),
    "followUpCount" INTEGER NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "conversionStatus" TEXT,
    "daysOpen" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mobile" TEXT,
    "firstPurchase" TIMESTAMP(3),
    "lastPurchase" TIMESTAMP(3),
    "salesperson" TEXT,
    "type" TEXT,
    "source" TEXT,
    "totalOrders" INTEGER NOT NULL DEFAULT 0,
    "ltv" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "aov" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "topCategory" TEXT,
    "lastProduct" TEXT,
    "daysSinceLast" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT,
    "lastContacted" TIMESTAMP(3),
    "nextFollowUp" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transaction" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "date" TIMESTAMP(3),
    "customerId" TEXT,
    "mobile" TEXT,
    "customerName" TEXT NOT NULL,
    "category" TEXT,
    "product" TEXT,
    "qty" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "orderValue" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "paymentStatus" TEXT,
    "amountPaid" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "orderStatus" TEXT,
    "salesperson" TEXT NOT NULL,
    "pendingAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FollowUp" (
    "id" TEXT NOT NULL,
    "followUpId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "mobile" TEXT,
    "date" TIMESTAMP(3),
    "time" TEXT,
    "salesperson" TEXT NOT NULL,
    "method" TEXT,
    "outcome" TEXT,
    "nextDate" TIMESTAMP(3),
    "nextAction" TEXT,
    "feedback" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Upcoming',
    "leadOutcome" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalespersonSetting" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "target" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "SalespersonSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityLog" (
    "id" TEXT NOT NULL,
    "logId" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT,
    "username" TEXT,
    "role" TEXT,
    "eventType" TEXT NOT NULL,
    "actionStatus" TEXT NOT NULL,
    "targetSheet" TEXT,
    "recordId" TEXT,
    "fingerprintHash" TEXT,
    "browserOs" TEXT,
    "sessionId" TEXT,
    "details" TEXT,
    "previousValue" TEXT,
    "newValue" TEXT,
    "source" TEXT NOT NULL DEFAULT 'Next.js Web App',

    CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DateFilter" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "preset" TEXT NOT NULL DEFAULT 'Last 30 Days',
    "customStart" TIMESTAMP(3),
    "customEnd" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DateFilter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SheetSnapshot" (
    "id" TEXT NOT NULL,
    "sheetName" TEXT NOT NULL,
    "rows" JSONB NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sourceSpreadsheet" TEXT,

    CONSTRAINT "SheetSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmSetting" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,

    CONSTRAINT "CrmSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_userId_key" ON "User"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_expiresAt_idx" ON "Session"("userId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Device_deviceId_key" ON "Device"("deviceId");

-- CreateIndex
CREATE INDEX "Device_userId_fingerprintHash_idx" ON "Device"("userId", "fingerprintHash");

-- CreateIndex
CREATE UNIQUE INDEX "Lead_leadId_key" ON "Lead"("leadId");

-- CreateIndex
CREATE INDEX "Lead_salesperson_stage_idx" ON "Lead"("salesperson", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_customerId_key" ON "Customer"("customerId");

-- CreateIndex
CREATE INDEX "Customer_salesperson_idx" ON "Customer"("salesperson");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_transactionId_key" ON "Transaction"("transactionId");

-- CreateIndex
CREATE INDEX "Transaction_date_salesperson_idx" ON "Transaction"("date", "salesperson");

-- CreateIndex
CREATE UNIQUE INDEX "FollowUp_followUpId_key" ON "FollowUp"("followUpId");

-- CreateIndex
CREATE INDEX "FollowUp_salesperson_nextDate_idx" ON "FollowUp"("salesperson", "nextDate");

-- CreateIndex
CREATE UNIQUE INDEX "SalespersonSetting_name_key" ON "SalespersonSetting"("name");

-- CreateIndex
CREATE UNIQUE INDEX "ActivityLog_logId_key" ON "ActivityLog"("logId");

-- CreateIndex
CREATE INDEX "ActivityLog_timestamp_userId_idx" ON "ActivityLog"("timestamp", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "SheetSnapshot_sheetName_key" ON "SheetSnapshot"("sheetName");

-- CreateIndex
CREATE UNIQUE INDEX "CrmSetting_key_key" ON "CrmSetting"("key");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
