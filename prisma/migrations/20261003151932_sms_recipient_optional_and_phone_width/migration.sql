-- AlterTable
ALTER TABLE "sms_messages" ALTER COLUMN "recipientId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "users" ALTER COLUMN "phone" SET DATA TYPE VARCHAR(64);
