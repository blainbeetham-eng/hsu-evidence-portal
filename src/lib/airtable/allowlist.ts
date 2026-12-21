// The only Airtable fields the portal may read (spec v0.3, Section 7).
//
// Airtable tokens cannot be limited to fields, so this list IS the boundary:
// every request asks for exactly these field IDs, and a sync that receives any
// other field fails without writing anything. To add a field, add it here and
// to the mapping below; tests/sync/allowlist.test.ts will refuse anything that
// touches cost, margin, price or quote data.

export const AIRTABLE_BASE_ID = "appB1rWuqM3XsYHQz";

export const TABLES = {
  agencies: {
    tableId: "tbl8DdAbPfoISaAHa",
    fields: {
      name: "fldEURLSCr4QYc4X8", // Agency Name
    },
  },
  suppliers: {
    tableId: "tblWq1IxsC9OJvuZL",
    fields: {
      name: "fldphz38YOGAnLmIO", // Name
      email: "fldX2LCZPtCN5cYHF", // Supplier Email
    },
  },
  contacts: {
    tableId: "tblHodh0GqyJEoZJZ",
    fields: {
      name: "fldbcEbHEw9fpcLCK", // Contact Name
      email: "fldqeUr0tXLAr4Plk", // Email
      role: "flduFFBeg1iuGURnV", // Role
      consentStatus: "fldNYmiqnUJBefXSy", // Consent Status
      agency: "fldgrRSmNA5mZZIhV", // Agency (link)
    },
  },
  properties: {
    tableId: "tblzgWr6yDs5Xjs1E",
    fields: {
      address: "fldYXw044yGBr8jvm", // Property Address
      propertyType: "fldXdnXZWP2L2vn4p", // Property Type
      agency: "fldM8nYyRwejPx7kz", // Agency (link)
      currentLandlord: "fldZ4Bw14JEgHKFOp", // Current Landlord (link)
      leaseRenewalDate: "fldJFK0HnOQT3D6LA", // Lease Renewal Date
    },
  },
  workOrders: {
    tableId: "tblTzwknkrpee6XUG",
    fields: {
      property: "fldzl2fOSilE7wwfN", // Property (link)
      activityType: "fldtFeMyIoXRylxGC", // Activity Type
      pipelineStatus: "fldap6Zr3XFS3GYAW", // Pipeline Status
      sourceOrderRef: "fld7pQswmgRudJTZS", // Source Order Ref
      landlord: "fld3MjcCRkk5bu4rQ", // Landlord (link)
      supplier: "fldBu2fXlwxDu92Ik", // Supplier (link)
      aiJobSummary: "fldbvoeI2QJnv8Hso", // AI Job Summary
      testData: "fld59U0dQpM0ocPXV", // Test data
      driveFolderLink: "fldnF9lSOuZnDDCga", // Drive Folder Link (Phase 2A, Import from Drive)
    },
  },
} as const;

export type TableKey = keyof typeof TABLES;

// Owner quotes (stage 1, 30 Nov 2026): the sell-side figures needed to quote insulation and
// heating/cooling. What the owner pays, the VEU discount and the owner's wording only; never
// supplier cost or margin. Synced into work_order_prices and (22 Dec 2026, Blain's OK) one row per
// supplier quote into supplier_quote_options, which only admins can read. Kept out of TABLES so
// none of it can reach the mirror tables landlords and agencies will read.
export const QUOTE_TABLES = {
  workOrderPrices: {
    tableId: "tblTzwknkrpee6XUG",
    fields: {
      clientPriceIncGst: "fldw0Yq0RLea4qc6L", // Work Orders: Client Price (Inc GST), lookup of the Accepted quote
      veuDiscountIncGst: "fldE7wKYrUvxvlp6p", // Work Orders: VEU Discount (Inc GST), lookup of the Accepted quote
      quoteDescription: "fldaPCmFVSCSKDOqU", // Work Orders: Quote Description (Blain's landlord-facing words)
      quoteSeparately: "fldjx417Z2ELIJuoT", // Work Orders: Quote separately (tickbox, 11 Dec 2026)
    },
  },
  quoteOptions: {
    tableId: "tbltrTGPVz11nE2Dg", // Supplier quotes: these six fields only
    fields: {
      workOrder: "fldghTsWNYe0Yb4AV", // Work Order (link)
      quoteNo: "fldRuKgcbY6zG7tqA", // Supplier Quote No
      status: "fld4r1WFaWMvofvoc", // Status
      clientPriceIncGst: "flda8uerFvFaTkGjd", // Client Price (inc GST)
      veuDiscountIncGst: "fldKOoPF2hUxDuEOa", // VEU Discount (inc GST)
      ownerWording: "fldd0UcfNkJvvtj8J", // Owner Quote Wording
    },
  },
} as const;

export type QuoteTableKey = keyof typeof QUOTE_TABLES;
export type AnyTableKey = TableKey | QuoteTableKey;

export function tableDef(key: AnyTableKey): { tableId: string; fields: Record<string, string> } {
  return key in TABLES ? TABLES[key as TableKey] : QUOTE_TABLES[key as QuoteTableKey];
}

// Never requested through TABLES (the mirror landlords and agencies read). Supplier quotes is read only
// through QUOTE_TABLES.quoteOptions. The tests enforce both.
export const FORBIDDEN_TABLE_IDS = [
  "tbltrTGPVz11nE2Dg", // Supplier quotes (quoted amounts, margin %, client price ex/inc GST)
];

export const FORBIDDEN_FIELD_IDS = [
  "fldwh5mHjL05F15Fb", // Supplier quotes: Quoted amount (supplier's price)
  "fldgAn19x4Kjwdwyq", // Supplier quotes: Margin %
  "fldb8eSIuZesTGzsl", // Supplier quotes: Client Price (ex GST)
  "fldLGL1XAtDpFWmxk", // Supplier quotes: Supplier (link)
  "fldlBdPWJ5lWmLFZt", // Supplier quotes: Quote Line Items
  "fldTJjQCizuy72IZ4", // Supplier quotes: Supplier Notes
  "fld4etui6nBIUXpz6", // Supplier quotes: Inclusions, Exclusions & Warranty
  "fldpMjp3xHWauWFxd", // Supplier quotes: Raw AI extraction
  "fldkZ686xLqnWfcSn", // Supplier quotes: Attachments
  "fldFdbrFbXMqUDOvp", // Work Orders: Final Cost (Ex GST)
  "fldLnouX94JgdUkMf", // Work Orders: Subsidy Amount
  "fldw0Yq0RLea4qc6L", // Work Orders: Client Price (Inc GST): only via QUOTE_TABLES (admin only)
  "fld0ze3EBQYCfTKTC", // Work Orders: Winning Supplier (lookup via Supplier quotes)
  "fldMGsVPh0gaDScwj", // Work Orders: Accepted quote count
  "fldPD13Ae5XXrWEAw", // Work Orders: Supplier quotes (link)
  "fldhH1GZMi81SEwWH", // Work Orders: Xero Quote ID
  "fldcni5xMPomakB4a", // Work Orders: Invoice PDF
  "fld4aEb7H78A3MhUY", // Work Orders: Quote PDF
  "fld1S5wY7biv36p1j", // Work Orders: Invoice Number
  "fld6iRhKHL3Ec6l0V", // Properties: Total Subsidy Value
  "fldhRfwJpPUqwZMi6", // Contacts: Phone
  "fldE1sZXEqeyzJ0fL", // Supplier: Supplier quotes (link)
];

export function fieldIds(table: AnyTableKey): string[] {
  return Object.values(tableDef(table).fields);
}
