-- Single-branch D1. No BEGIN or COMMIT: D1 owns the transaction.
CREATE TABLE staff (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','cashier','waiter')),
  salt TEXT NOT NULL, verifier TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
CREATE TABLE sessions (
  digest TEXT PRIMARY KEY, staff_id TEXT NOT NULL REFERENCES staff(id), expires INTEGER NOT NULL
);
CREATE INDEX expire_session ON sessions(expires);
-- live holds the single open shift and its running totals. No heartbeat writes.
CREATE TABLE control (
  id INTEGER PRIMARY KEY CHECK(id=1), v INTEGER NOT NULL CHECK(v>=0),
  catalog_v INTEGER NOT NULL, patch TEXT CHECK(patch IS NULL OR json_valid(patch)), cutoff TEXT NOT NULL, live TEXT CHECK(live IS NULL OR json_valid(live))
);
CREATE TABLE catalog (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL CHECK(json_valid(body)));
CREATE TABLE menu_items (
  id TEXT PRIMARY KEY, body TEXT NOT NULL CHECK(json_valid(body) AND json_extract(body,'$.id')=id)
);
CREATE TABLE counters (business_date TEXT PRIMARY KEY, n INTEGER NOT NULL CHECK(n>0));
CREATE TABLE orders (
  id TEXT PRIMARY KEY, number TEXT UNIQUE NOT NULL, open_table TEXT,
  body TEXT NOT NULL CHECK(json_valid(body) AND json_extract(body,'$.id')=id
     AND json_extract(body,'$.number')=number AND json_extract(body,'$.total') BETWEEN 0 AND 999999999
     AND (open_table IS NOT NULL)=(json_extract(body,'$.status')='OPEN')
     AND (open_table IS NULL OR open_table=json_extract(body,'$.table_id')))
);
CREATE UNIQUE INDEX one_open ON orders(open_table) WHERE open_table IS NOT NULL;
CREATE TABLE shifts (seq INTEGER PRIMARY KEY, body TEXT NOT NULL CHECK(json_valid(body)));
CREATE TABLE payments (
  seq INTEGER PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), business_date TEXT NOT NULL,
  body TEXT NOT NULL CHECK(json_valid(body) AND json_extract(body,'$.amount')<>0
    AND json_extract(body,'$.order_id')=order_id AND json_extract(body,'$.business_date')=business_date)
);
CREATE INDEX payment_day ON payments(business_date);
CREATE INDEX payment_bill ON payments(order_id);
CREATE TABLE reversals (order_id TEXT PRIMARY KEY REFERENCES orders(id),body TEXT NOT NULL CHECK(json_valid(body)));
CREATE TABLE cash (seq INTEGER PRIMARY KEY,shift_id TEXT NOT NULL,body TEXT NOT NULL CHECK(json_valid(body)));
CREATE INDEX cash_shift ON cash(shift_id);
CREATE TABLE prints (seq INTEGER PRIMARY KEY,order_id TEXT NOT NULL REFERENCES orders(id),body TEXT NOT NULL CHECK(json_valid(body)));
CREATE INDEX printed_bill ON prints(order_id);
CREATE TABLE stock_moves (seq INTEGER PRIMARY KEY,body TEXT NOT NULL CHECK(json_valid(body)));
-- A single append is also the idempotency receipt. Key is scoped to the employee.
CREATE TABLE audit_log (
  v INTEGER PRIMARY KEY CHECK(v>0), actor TEXT NOT NULL, idem TEXT NOT NULL,
  body TEXT NOT NULL CHECK(json_valid(body) AND json_extract(body,'$.v')=v AND json_extract(body,'$.actor')=actor
     AND json_extract(body,'$.details.key')=idem),
  UNIQUE(actor,idem)
);
CREATE TRIGGER order_frozen BEFORE UPDATE ON orders WHEN OLD.open_table IS NULL OR OLD.id<>NEW.id OR OLD.number<>NEW.number BEGIN SELECT RAISE(ABORT,'order_frozen'); END;
CREATE TRIGGER keep_orders BEFORE DELETE ON orders BEGIN SELECT RAISE(ABORT,'keep_orders'); END;
CREATE TRIGGER stay_online BEFORE DELETE ON control BEGIN SELECT RAISE(ABORT,'keep_control'); END;
CREATE TRIGGER lock_payments_UPDATE BEFORE UPDATE ON payments BEGIN SELECT RAISE(ABORT,'append_only_payments'); END;
CREATE TRIGGER lock_payments_DELETE BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT,'append_only_payments'); END;
CREATE TRIGGER lock_reversals_UPDATE BEFORE UPDATE ON reversals BEGIN SELECT RAISE(ABORT,'append_only_reversals'); END;
CREATE TRIGGER lock_reversals_DELETE BEFORE DELETE ON reversals BEGIN SELECT RAISE(ABORT,'append_only_reversals'); END;
CREATE TRIGGER lock_shifts_UPDATE BEFORE UPDATE ON shifts BEGIN SELECT RAISE(ABORT,'append_only_shifts'); END;
CREATE TRIGGER lock_shifts_DELETE BEFORE DELETE ON shifts BEGIN SELECT RAISE(ABORT,'append_only_shifts'); END;
CREATE TRIGGER lock_cash_UPDATE BEFORE UPDATE ON cash BEGIN SELECT RAISE(ABORT,'append_only_cash'); END;
CREATE TRIGGER lock_cash_DELETE BEFORE DELETE ON cash BEGIN SELECT RAISE(ABORT,'append_only_cash'); END;
CREATE TRIGGER lock_stock_moves_UPDATE BEFORE UPDATE ON stock_moves BEGIN SELECT RAISE(ABORT,'append_only_stock_moves'); END;
CREATE TRIGGER lock_stock_moves_DELETE BEFORE DELETE ON stock_moves BEGIN SELECT RAISE(ABORT,'append_only_stock_moves'); END;
CREATE TRIGGER lock_prints_UPDATE BEFORE UPDATE ON prints BEGIN SELECT RAISE(ABORT,'append_only_prints'); END;
CREATE TRIGGER lock_prints_DELETE BEFORE DELETE ON prints BEGIN SELECT RAISE(ABORT,'append_only_prints'); END;
CREATE TRIGGER lock_audit_log_UPDATE BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT,'append_only_audit_log'); END;
CREATE TRIGGER lock_audit_log_DELETE BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT,'append_only_audit_log'); END;
