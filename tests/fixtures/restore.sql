CREATE SCHEMA demo;
CREATE SEQUENCE demo.counter START 42;
CREATE TABLE demo.items (id integer PRIMARY KEY, label text);
CREATE TABLE demo.orders (id integer PRIMARY KEY, item integer);
CREATE FUNCTION demo.increment(i integer) RETURNS integer AS $$ SELECT i + 1; $$ LANGUAGE sql;
COPY demo.items (id, label) FROM stdin;
1	apple
2	banana
\.
COPY demo.orders (id, item) FROM stdin;
10	2
\.
ALTER TABLE ONLY demo.orders ADD CONSTRAINT order_item FOREIGN KEY (item) REFERENCES demo.items(id);
CREATE VIEW demo.labels AS SELECT label FROM demo.items;
