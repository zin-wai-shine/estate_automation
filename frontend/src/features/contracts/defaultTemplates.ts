import type { ContractDocument, ContractTemplate } from '../types';
import { createCell, DEFAULT_TABLE_STYLE } from './utils/templateEngine';

export const BUILTIN_CONTRACT_TEMPLATES: ContractTemplate[] = [
  {
    id: 'tpl_blank_contract',
    name: 'Blank Contract (Clean Start)',
    description: 'Clean empty contract with 0 pre-assigned fields — write your own clauses and assign places as you go',
    category: 'General & Service',
    isBuiltIn: true,
    updatedAt: 1798174000000,
    style: {
      pageBg: '#FFFFFF',
      textColor: '#0F172A',
      headingColor: '#0F172A',
      accentColor: '#0F172A',
      fontFamily: 'Sarabun, Inter, sans-serif',
      fontSize: 13.5,
      lineHeight: 1.65,
      paddingX: 46,
      paddingY: 42,
      logoText: '',
      logoPosition: 'right',
      logoHeight: 34,
    },
    fields: [],
    pages: [
      {
        id: 'blank_p1',
        title: 'Page 1',
        visible: true,
        blocks: [
          {
            id: 'blank_b1',
            type: 'text',
            title: 'Page 1 Content',
            visible: true,
            contentHtml: `<p><br></p>`,
          },
        ],
      },
    ],
  },
  {
    id: 'tpl_condo_lease_en',
    name: 'Condo Lease Agreement',
    description: 'Real estate residential lease agreement with Tenant/Owner fields & schedule tables',
    category: 'Real Estate',
    isBuiltIn: true,
    updatedAt: 1798173000000,
    style: {
      pageBg: '#FFFFFF',
      textColor: '#0A2540',
      headingColor: '#0F172A',
      accentColor: '#2563EB',
      fontFamily: 'Inter, "Helvetica Neue", Arial, sans-serif',
      fontSize: 13.5,
      lineHeight: 1.6,
      paddingX: 46,
      paddingY: 42,
      logoText: 'BoltHaven Property',
      logoPosition: 'right',
      logoHeight: 34,
    },
    fields: [
      { id: 'f_date', key: 'contract_date', label: 'Agreement Date', type: 'date', value: '2026-12-25' },
      { id: 'f_landlord', key: 'landlord_name', label: 'Landlord / Owner Name', type: 'text', value: 'Somchai Prasert' },
      { id: 'f_tenant', key: 'tenant_name', label: 'Tenant Full Name', type: 'text', value: 'Alex Morgan' },
      { id: 'f_tenant_id', key: 'tenant_id_no', label: 'Tenant Passport / ID', type: 'text', value: 'AB9482710' },
      { id: 'f_project', key: 'project_name', label: 'Condo / Project Name', type: 'text', value: 'Ashton Asoke' },
      { id: 'f_unit', key: 'unit_number', label: 'Unit & Floor', type: 'text', value: '2804 (28th Floor)' },
      { id: 'f_rent', key: 'monthly_rent', label: 'Monthly Rent', type: 'text', value: '35,000 THB' },
      { id: 'f_deposit', key: 'security_deposit', label: 'Security Deposit', type: 'text', value: '70,000 THB (2 Months)' },
      { id: 'f_start', key: 'lease_start', label: 'Lease Start Date', type: 'date', value: '2027-01-01' },
      { id: 'f_end', key: 'lease_end', label: 'Lease End Date', type: 'date', value: '2027-12-31' },
      {
        id: 'f_terms_list',
        key: 'included_facilities',
        label: 'Included Amenities & Furnishings',
        type: 'list',
        value: '',
        listItems: [
          'Fully furnished living room with 55-inch Smart TV, sofa set, and dining table.',
          'Built-in kitchen with refrigerator, microwave, electric stove, and washing machine.',
          'Access to sky pool, fitness center, and 1 fixed parking space.',
        ],
      },
    ],
    pages: [
      {
        id: 'page_1',
        title: 'Page 1',
        visible: true,
        blocks: [
          {
            id: 'blk_intro',
            type: 'text',
            title: 'Introductory section',
            visible: true,
            contentHtml: `<h2>Residential Lease Agreement</h2><p>This Residential Lease Agreement ("Agreement") is made and entered into on {{contract_date}} by and between <strong>{{landlord_name}}</strong> ("Landlord") and <strong>{{tenant_name}}</strong> (Passport / ID: {{tenant_id_no}}) ("Tenant").</p>`,
          },
          {
            id: 'blk_premises',
            type: 'text',
            title: '1. Leased Premises & Term',
            visible: true,
            contentHtml: `<h3>1. Leased Premises &amp; Term</h3><p>Landlord agrees to lease to Tenant the residential condominium unit located at <strong>{{project_name}}</strong>, Unit <strong>{{unit_number}}</strong>. The lease term commences on <strong>{{lease_start}}</strong> and expires on <strong>{{lease_end}}</strong>.</p>`,
          },
          {
            id: 'blk_schedule_tbl',
            type: 'table',
            title: 'Payment & Deposit Schedule Table',
            visible: true,
            caption: 'Financial & Payment Summary',
            tableStyle: {
              ...DEFAULT_TABLE_STYLE,
              borderRadius: 12,
              headerBg: '#0F172A',
              headerTextColor: '#FFFFFF',
              borderColor: '#CBD5E1',
            },
            rows: [
              [
                createCell('Payment Summary (Assigned Contract Values)', { colSpan: 3, align: 'center', bold: true }),
                createCell('', { mergedInto: { row: 0, col: 0 } }),
                createCell('', { mergedInto: { row: 0, col: 0 } }),
              ],
              [
                createCell('Item / Description', { bold: true }),
                createCell('Due Schedule', { bold: true }),
                createCell('Amount', { bold: true, align: 'right' }),
              ],
              [
                createCell('Monthly Rental Rate'),
                createCell('1st–5th of each month'),
                createCell('{{monthly_rent}}', { align: 'right', bold: true }),
              ],
              [
                createCell('Refundable Security Deposit'),
                createCell('Upon Contract Signing'),
                createCell('{{security_deposit}}', { align: 'right', bold: true }),
              ],
              [
                createCell('Advance Rental (1st Month)'),
                createCell('Before Move-in ({{lease_start}})'),
                createCell('{{monthly_rent}}', { align: 'right', bold: true }),
              ],
            ],
          },
          {
            id: 'blk_furnishings',
            type: 'text',
            title: '2. Included Fixtures & Furnishings',
            visible: true,
            contentHtml: `<h3>2. Included Fixtures &amp; Furnishings</h3><p>The leased unit includes the following items verified upon handover:</p><p>{{included_facilities}}</p>`,
          },
          {
            id: 'blk_terms',
            type: 'text',
            title: '3. Standard Terms & Signatures',
            visible: true,
            contentHtml: `<h3>3. Terms &amp; Conditions</h3><p>Tenant agrees to maintain the premises in good condition, comply with condominium juristic regulations, and refrain from unauthorized subleasing. Utilities (electricity and water) shall be paid by Tenant according to official meter billing.</p><p><strong>Signed by Landlord:</strong> ________________________ &nbsp;&nbsp;&nbsp; <strong>Signed by Tenant:</strong> ________________________</p>`,
          },
        ],
      },
    ],
  },
  {
    id: 'tpl_simple_service',
    name: 'Simple Contract',
    description: 'Clean agreement layout with Scope of Work, Deliverables & Installments',
    category: 'General & Service',
    isBuiltIn: true,
    updatedAt: 1798172500000,
    style: {
      pageBg: '#FFFFFF',
      textColor: '#0A2540',
      headingColor: '#0A2540',
      accentColor: '#1E293B',
      fontFamily: 'Poppins, Inter, sans-serif',
      fontSize: 13.5,
      lineHeight: 1.65,
      paddingX: 48,
      paddingY: 44,
      logoText: 'DesignPaypa',
      logoPosition: 'right',
      logoHeight: 32,
    },
    fields: [
      { id: 's_date', key: 'agreement_date', label: 'Agreement Date', type: 'date', value: '2026-12-25' },
      { id: 's_client', key: 'client_name', label: 'Client Name', type: 'text', value: 'BoltHaven Co., Ltd.' },
      { id: 's_contractor', key: 'contractor_name', label: 'Contractor Name', type: 'text', value: 'Zin Wai Shine' },
      { id: 's_start', key: 'start_date', label: 'Start Date', type: 'date', value: '2027-01-05' },
      { id: 's_end', key: 'end_date', label: 'End Date', type: 'date', value: '2027-03-05' },
      { id: 's_fee', key: 'total_fee', label: 'Total Agreed Fee', type: 'text', value: '85,000 THB' },
      {
        id: 's_deliv',
        key: 'deliverables_list',
        label: 'Deliverables',
        type: 'list',
        value: '',
        listItems: [
          'Branding services, including brand strategy consultation, logo design, and brand guidelines as agreed upon by both parties.',
          'Web design services, including the design and development of a new responsive website for the Client.',
        ],
      },
    ],
    pages: [
      {
        id: 'sp_1',
        title: 'Page 1',
        visible: true,
        blocks: [
          {
            id: 'sb_1',
            type: 'text',
            title: 'Introductory section',
            visible: true,
            contentHtml: `<h2>Design Contract Agreement</h2><p>This Design Service Agreement (the "Agreement") is made and entered into on {{agreement_date}} by and between <strong>{{client_name}}</strong> ("Client") and <strong>{{contractor_name}}</strong> ("Contractor").</p>`,
          },
          {
            id: 'sb_2',
            type: 'text',
            title: 'Scope of work',
            visible: true,
            contentHtml: `<h3>1. Purpose</h3><p>The purpose of this Agreement is to outline the terms and conditions for the branding and web design services to be provided by Contractor to Client between {{start_date}} and {{end_date}}.</p><h3>2. Scope of work</h3><p>Contractor will provide the following services to Client:</p><p>{{deliverables_list}}</p>`,
          },
          {
            id: 'sb_3',
            type: 'table',
            title: 'Payment and Ongoing costs',
            visible: true,
            caption: 'Installment Payment Milestones',
            tableStyle: {
              ...DEFAULT_TABLE_STYLE,
              borderRadius: 10,
              headerBg: '#0A2540',
              headerTextColor: '#FFFFFF',
            },
            rows: [
              [
                createCell('Milestone', { bold: true }),
                createCell('Allocation', { bold: true, align: 'center' }),
                createCell('Condition', { bold: true }),
              ],
              [
                createCell('Initial Deposit'),
                createCell('50%', { align: 'center', bold: true }),
                createCell('Due on acceptance of agreement (Total: {{total_fee}})'),
              ],
              [
                createCell('Brand Delivery'),
                createCell('25%', { align: 'center', bold: true }),
                createCell('Due on completion of brand design work'),
              ],
              [
                createCell('Final Launch'),
                createCell('25%', { align: 'center', bold: true }),
                createCell('Due on completion of web design work'),
              ],
            ],
          },
          {
            id: 'sb_4',
            type: 'text',
            title: 'Terms',
            visible: true,
            contentHtml: `<h3>3. Terms</h3><p>This Agreement will begin on {{start_date}} and will remain in effect until all services have been completed on or before {{end_date}}.</p>`,
          },
        ],
      },
    ],
  },
  {
    id: 'tpl_booking_receipt',
    name: 'Property Booking Contract',
    description: 'Reservation & earnest deposit confirmation contract with payment table',
    category: 'Real Estate',
    isBuiltIn: true,
    updatedAt: 1798172000000,
    style: {
      pageBg: '#FFFFFF',
      textColor: '#0F172A',
      headingColor: '#0F172A',
      accentColor: '#0284C7',
      fontFamily: 'Inter, sans-serif',
      fontSize: 13.5,
      lineHeight: 1.6,
      paddingX: 46,
      paddingY: 42,
      logoText: 'BoltHaven Property',
      logoPosition: 'left',
      logoHeight: 34,
    },
    fields: [
      { id: 'b_date', key: 'booking_date', label: 'Booking Date', type: 'date', value: '2026-12-25' },
      { id: 'b_buyer', key: 'buyer_name', label: 'Buyer / Tenant Name', type: 'text', value: 'John Doe' },
      { id: 'b_agent', key: 'agent_name', label: 'Authorized Agent', type: 'text', value: 'BoltHaven Team' },
      { id: 'b_project', key: 'property_title', label: 'Property & Unit', type: 'text', value: 'Ideo Sukhumvit 93 · Unit 1902' },
      { id: 'b_booking_amt', key: 'booking_fee', label: 'Booking Deposit', type: 'text', value: '18,000 THB' },
      { id: 'b_movein', key: 'move_in_date', label: 'Scheduled Signing / Move-In', type: 'date', value: '2027-01-10' },
    ],
    pages: [
      {
        id: 'bp_1',
        title: 'Page 1',
        visible: true,
        blocks: [
          {
            id: 'bb_1',
            type: 'text',
            title: 'Reservation Header',
            visible: true,
            contentHtml: `<h2>Property Booking &amp; Deposit Receipt</h2><p>Issued on <strong>{{booking_date}}</strong> by <strong>{{agent_name}}</strong> to confirm reservation for <strong>{{buyer_name}}</strong> on property <strong>{{property_title}}</strong>.</p>`,
          },
          {
            id: 'bb_2',
            type: 'table',
            title: 'Booking Payment Breakdown',
            visible: true,
            caption: 'Reservation Summary',
            tableStyle: {
              ...DEFAULT_TABLE_STYLE,
              borderRadius: 12,
              headerBg: '#1E293B',
              headerTextColor: '#FFFFFF',
            },
            rows: [
              [
                createCell('Property', { bold: true }),
                createCell('Booking Fee Paid', { bold: true, align: 'right' }),
                createCell('Move-In / Signing Date', { bold: true, align: 'right' }),
              ],
              [
                createCell('{{property_title}}'),
                createCell('{{booking_fee}}', { align: 'right', bold: true }),
                createCell('{{move_in_date}}', { align: 'right' }),
              ],
            ],
          },
          {
            id: 'bb_3',
            type: 'text',
            title: 'Confirmation Clause',
            visible: true,
            contentHtml: `<h3>Reservation Terms</h3><p>The booking deposit of <strong>{{booking_fee}}</strong> secures the unit exclusively until <strong>{{move_in_date}}</strong> and shall be credited toward the first rental/purchase payment upon contract signing.</p>`,
          },
        ],
      },
    ],
  },
];

export function rekeyContractPagesAndBlocks(
  pages: ContractTemplate['pages'],
  style: ContractTemplate['style']
): { pages: ContractTemplate['pages']; style: ContractTemplate['style'] } {
  const pageIdMap = new Map<string, string>();
  const stamp = Date.now().toString(36);
  const rekeyedPages = (pages || []).map((page, pIdx) => {
    const newPageId = `page_${stamp}_${Math.random().toString(36).slice(2, 6)}_${pIdx + 1}`;
    pageIdMap.set(page.id, newPageId);
    const rekeyedBlocks = (page.blocks || []).map((blk, bIdx) => ({
      ...blk,
      id: `${blk.type === 'table' ? 'tbl' : 'txt'}_${stamp}_${Math.random().toString(36).slice(2, 6)}_${bIdx + 1}`,
    }));
    return {
      ...page,
      id: newPageId,
      blocks: rekeyedBlocks,
    };
  });

  const nextStyle = { ...style };
  if (nextStyle.signPlace?.pageIds?.length) {
    nextStyle.signPlace = {
      ...nextStyle.signPlace,
      pageIds: nextStyle.signPlace.pageIds.map((pid) => pageIdMap.get(pid) || pid),
    };
  }
  if (nextStyle.footerPageIds?.length) {
    nextStyle.footerPageIds = nextStyle.footerPageIds.map((pid) => pageIdMap.get(pid) || pid);
  }

  return { pages: rekeyedPages, style: nextStyle };
}

export function cloneTemplateToDocument(
  template: ContractTemplate,
  docName?: string
): ContractDocument {
  const deep = JSON.parse(JSON.stringify(template)) as ContractTemplate;
  const rekeyed = rekeyContractPagesAndBlocks(deep.pages, deep.style);
  return {
    id: `contract_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: docName || `${deep.name} Draft`,
    templateId: deep.id,
    templateName: deep.name,
    updatedAt: Date.now(),
    style: rekeyed.style,
    fields: deep.fields,
    pages: rekeyed.pages,
  };
}
