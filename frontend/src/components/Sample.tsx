import { Play } from "lucide-react";
import { useNavigate } from "react-router-dom";

const sql = `-- Synthetic bookstore example
CREATE SCHEMA shop;
CREATE TABLE shop.customers (id integer PRIMARY KEY, name text NOT NULL);
CREATE TABLE shop.orders (id integer PRIMARY KEY, customer_id integer NOT NULL, total numeric);
CREATE TABLE shop.notes (order_id integer, body text);
ALTER TABLE ONLY shop.orders ADD CONSTRAINT orders_customer_fk FOREIGN KEY (customer_id) REFERENCES shop.customers(id);
ALTER TABLE ONLY shop.notes ADD CONSTRAINT notes_order_fk FOREIGN KEY (order_id) REFERENCES shop.orders(id);
CREATE VIEW shop.order_totals AS SELECT customer_id, sum(total) FROM shop.orders GROUP BY customer_id;
COPY shop.customers (id, name) FROM stdin;
1\tAvery
\\.
COPY shop.orders (id, customer_id, total) FROM stdin;
101\t1\t24.50
\\.
COPY shop.notes (order_id, body) FROM stdin;
101\tGift wrap
\\.
`;
export function sampleFile() {
  return new File([sql], "bookshop.sql", {type:"text/plain"});
}

export function SampleButton() {
  const navigate = useNavigate();
  return <button className="secondary-action" onClick={() => navigate("/splitter?sample=bookshop")}><Play size={16}/> Try sample dump</button>;
}

export function SchemaArt() {
  return <svg viewBox="0 0 390 216" className="schema-art" aria-hidden="true">
    <defs><pattern id="dots" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#8adedb" opacity=".24"/></pattern></defs>
    <rect width="390" height="216" fill="url(#dots)"/>
    <g fill="none" stroke="#68ded1" strokeWidth="2"><path d="M148 64H182Q193 64 193 75V98Q193 109 205 109H237M148 168H182Q193 168 193 157V140Q193 129 205 129H237"/></g>
    {[["customers",18,17,"id","name"],["notes",18,121,"order_id","body"],["orders",237,65,"id","customer_id"]].map(([title,x,y,a,b])=>
      <g key={title} transform={`translate(${x} ${y})`} fontSize="12" fill="#d0e8ed" fontFamily="monospace">
        <rect width="130" height="82" rx="9" fill="#123748" stroke="#417183"/>
        <path d="M0 29H130" stroke="#417183"/><text x="13" y="19" fontWeight="bold" fill="#78f4dc">{title}</text>
        <text x="13" y="49">{a}</text><text x="13" y="68">{b}</text>
      </g>)}
    {[[148,64],[148,168],[237,109],[237,129]].map(([x,y])=><circle key={y} cx={x} cy={y} r="4" fill="#83f8d9"/>)}
  </svg>;
}
