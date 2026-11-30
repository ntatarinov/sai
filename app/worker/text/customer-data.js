// The customer block of a model request (REQ-119 criterion 5; the code design M2WORK, 4.10.1; ARCH §9.2): the
// customer's text reaches a model only inside <customer_data>…</customer_data>, after the constant system prompt.
// The value is written as its JSON text with &, < and > escaped as &amp;, &lt; and &gt;, so a planted
// </customer_data> (or any other tag) inside the value is inert text and cannot close the block.

/**
 * @param {unknown} value a JSON value (the payload fields of a job)
 * @returns {string}
 */
export function customerBlock(value) {
  const json = JSON.stringify(value);
  if (typeof json !== "string")
    throw new TypeError("customer data must be a JSON value");
  const escaped = json
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return `<customer_data>${escaped}</customer_data>`;
}
