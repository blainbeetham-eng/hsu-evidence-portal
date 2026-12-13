// Owner quote terms. Source: "HSU Rental/Claude build/HSU_Owner_Quote_Terms_DRAFT.md" (OneDrive),
// with Blain's decisions of 30 Nov 2026. NOT yet reviewed by the lawyer (TERMS_REVIEWED false).
// Blain approved this version for sending on 9 Dec 2026 (TERMS_APPROVED), so the PDF carries no
// draft banner; he checks the terms himself before sending any quote with a VEU rebate.
// Change the wording here and bump TERMS_VERSION; an issued quote keeps the version it was issued with.

export const TERMS_VERSION = "2026-12-14";
export const TERMS_REVIEWED = false;
/** Who approved this version for sending before legal review, or null (then every PDF says "Draft terms"). */
export const TERMS_APPROVED: string | null = "Blain Beetham, 9 Dec 2026; GST and VEU wording 14 Dec 2026 (not legally reviewed)";

export const BUSINESS = {
  name: "HomeStar Upgrades",
  legal: "Albaleo Pty Ltd",
  abn: "19 665 142 718",
  web: "homestarupgrades.com",
};

export type TermsInput = { validityDays: number; depositCents: number | null; depositDays: number; agency: string | null; hasRebate: boolean };

const dollars = (c: number) => `$${(c / 100).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// "About these upgrades" on the quote, from Blain's manual quote template (8 Dec 2026).
export const QUOTE_ABOUT =
  "New minimum energy efficiency standards for Victorian rental properties start applying from March 2027. These works are designed to help this property meet the relevant standard before it applies.";

export const VEU_NOTE =
  "VEU discounts are provided under the Victorian Energy Upgrades program by the Accredited Person named on each line. They are taken off the total (including GST) shown above, so you don't need to claim anything. To receive them, you'll be asked to sign the Accredited Person's VEU assignment form, which lets them claim the energy certificates for that upgrade. See terms 6 to 8.";

export function quoteTerms(t: TermsInput): { n: number; title: string; body: string }[] {
  const agent = t.agency ? `your managing agent, ${t.agency},` : "your managing agent";
  const clauses: [string, string][] = [
    ["About this quote", "This quote is for the works described on each line, at the property shown. It's based on our site visit and/or the property's energy assessment report. Anything not described on a line is excluded."],
    ["Price", "Prices on each line are shown excluding GST and before any VEU discount. GST is added to the total, any VEU discount is then taken off, and the total payable includes GST. The price is fixed for the work described, unless a variation is agreed under term 4."],
    ["Validity", `This quote is valid for ${t.validityDays} days from the date shown. After that, or if we issue a new version, this quote can no longer be accepted.`],
    ["Variations", "If conditions on site differ from what we could reasonably expect (for example concealed damage, carpentry needed before doors or windows can be sealed, asbestos, unsafe roof access, or an electrical supply that needs upgrading), we'll stop and tell you before doing any extra work, and give you a written variation to approve. We won't charge for extra work you haven't approved."],
    ["Who does the work", "HomeStar Upgrades is responsible for the works. We carry out draughtproofing and showerhead work ourselves and use qualified, licensed installers from our panel for insulation and heating/cooling. Products are installed to the manufacturer's instructions and the relevant Australian Standards."],
    ["Government rebates (VEU)", "Where a VEU discount is shown, it's provided by the Accredited Person named on that line and is taken off the total payable. The discount is available because the upgrade is expected to meet the Victorian Energy Upgrades program rules for your property and the product installed."],
    ["What you need to do for the rebate", "You agree to sign the Accredited Person's VEU assignment form (and any other program form they need) when asked; to give accurate information about the property (for example ownership, existing heating, and whether the property is a residence); and to allow the Accredited Person, or the Essential Services Commission or its auditors, to contact you and inspect the installation if the program requires it."],
    ["If the rebate isn't approved", "The VEU discount depends on the Accredited Person's claim being approved under the program rules. Before works start, we and the Accredited Person check that the property and product are expected to qualify; if they don't, we'll tell you and you can cancel at no cost. If a VEU discount shown on this quote isn't approved after the works are done, you pay the difference, and we'll invoice it with the written reasons. You pay nothing extra if it wasn't approved because of an error by HomeStar Upgrades, our installer or the Accredited Person."],
    ["Access", "You authorise HomeStar Upgrades and its installers to arrange access through your property manager and tenant. We'll agree a time with the tenant and give notice as the Residential Tenancies Act requires."],
    ["Deposit and payment", `${t.depositCents ? `The deposit of ${dollars(t.depositCents)} (inc GST) is payable within ${t.depositDays} days of acceptance, and works are booked once it's received. ` : ""}The invoice${t.depositCents ? " for the balance" : ""} is issued to you when the works are complete, and is payable within 30 days of the invoice date. Where ${agent} pays invoices on your behalf, we send the invoice to them to pay from your rental income; you remain responsible for payment.`],
    ["Warranty", "Products carry the manufacturer's warranty. For insulation and heating/cooling, the installer's workmanship warranty is shown on the line. These are in addition to your rights under the Australian Consumer Law, which can't be excluded."],
    ["Evidence of works", "We record photos and details of the completed works for you and your property manager. This is a record of the works, not a certificate of compliance with the minimum rental standards."],
    ["Cancelling", `You can cancel at no cost before works are booked with the tenant${t.depositCents ? ", and the deposit is refunded" : ""}. If you cancel after that, we may charge for costs already incurred (for example materials ordered or a wasted call-out), and we'll show you these costs.`],
    ["Your information", `We share your name, contact details and the property details with our installers and the Accredited Person only as needed to do the works and process the rebate. See our privacy policy at ${BUSINESS.web}.`],
    ["Accepting this quote", `You accept this quote by signing and returning it, or by replying to the email it came with ("I accept quote" and its number) with your full name. Accepting forms an agreement between you and ${BUSINESS.legal} t/a ${BUSINESS.name} on these terms. You confirm you are the owner of the property or are authorised to accept on the owner's behalf.`],
  ];
  return clauses.map(([title, body], i) => ({ n: i + 1, title, body }));
}
