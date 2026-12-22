CREATE TABLE customer_number_sequences(company_id INTEGER PRIMARY KEY REFERENCES companies(id), last_value INTEGER NOT NULL DEFAULT 0);
