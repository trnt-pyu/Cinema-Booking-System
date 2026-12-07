-- Notification-owned database only; never run against Core/Payment.
CREATE TABLE IF NOT EXISTS notification_receipts (
  source varchar(64) NOT NULL CHECK (source = 'core-service'),
  event_id varchar(128) NOT NULL,
  fingerprint char(64) NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  status varchar(16) NOT NULL CHECK (status IN ('processing','sent','unknown')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source,event_id)
);
