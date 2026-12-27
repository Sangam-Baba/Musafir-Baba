// Posts a booking page's hidden PayU form.
// The backend says which PayU to use (test.payu.in locally, secure.payu.in in
// production) and the form follows it. Anything else, or nothing, keeps the
// form's own action (live PayU), exactly as before.
const PAYU_URLS = new Set([
  "https://secure.payu.in/_payment",
  "https://test.payu.in/_payment",
]);

export function submitPayuForm(form: HTMLFormElement | null, payuUrl?: unknown) {
  if (!form) return;
  if (typeof payuUrl === "string" && PAYU_URLS.has(payuUrl)) form.action = payuUrl;
  form.submit();
}
