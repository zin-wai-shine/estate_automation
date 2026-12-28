export type ContractFieldType = 'text' | 'date' | 'number' | 'textarea' | 'list';

export interface ContractField {
  id: string;
  key: string;
  label: string;
  type: ContractFieldType;
  value: string;
  listItems?: string[];
  placeholder?: string;
  hint?: string;
  bold?: boolean;
  fontSize?: number;
}

export interface ContractTableCell {
  id: string;
  text: string;
  colSpan?: number;
  rowSpan?: number;
  mergedInto?: { row: number; col: number } | null;
  align?: 'left' | 'center' | 'right' | 'justify';
  bold?: boolean;
  bg?: string;
  color?: string;
}

export type ContractTableHeaderPosition = 'top' | 'left' | 'right' | 'top-left' | 'none';

export interface ContractTableStyle {
  borderRadius: number;
  borderWidth: number;
  borderColor: string;
  headerBg: string;
  headerTextColor: string;
  striped: boolean;
  stripedBg: string;
  cellPadding: number;
  cellPaddingY?: number;
  cellPaddingX?: number;
  gridMode: 'all' | 'horizontal' | 'outer';
  fontSize: number;
  hasHeaderRow: boolean;
  headerPosition?: ContractTableHeaderPosition;
}

export interface ContractTextBlock {
  id: string;
  type: 'text';
  title: string;
  visible: boolean;
  contentHtml: string;
}

export interface ContractTableBlock {
  id: string;
  type: 'table';
  title: string;
  visible: boolean;
  caption?: string;
  rows: ContractTableCell[][];
  columnWidths?: number[];
  tableStyle: ContractTableStyle;
}

export type ContractBlock = ContractTextBlock | ContractTableBlock;

export interface ContractPage {
  id: string;
  title: string;
  visible: boolean;
  blocks: ContractBlock[];
  signPlace?: ContractSignPlaceConfig;
}

export type ContractPageNumberPosition =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';

export type ContractPageNumberFormat = 'current_total' | 'number_only';

export type ContractSignBoxAlign = 'left' | 'center' | 'right';
export type ContractSignPlaceScope = 'all_pages' | 'last_page' | 'custom_pages';

export interface ContractSignBox {
  id: string;
  lineStyle?: 'dotted_top' | 'inline_signed';
  prefixText?: string;
  labelText: string;
  nameText?: string;
  showDateLine?: boolean;
  dateLineText?: string;
  align: ContractSignBoxAlign;
}

export interface ContractSignPlaceConfig {
  enabled: boolean;
  scope: ContractSignPlaceScope;
  pageIds?: string[];
  columns: number;
  fontSize?: number;
  boxes: ContractSignBox[];
}

export interface ContractStyle {
  pageBg: string;
  textColor: string;
  headingColor: string;
  accentColor: string;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  paddingX: number;
  paddingY: number;
  logoUrl?: string;
  logoText?: string;
  logoPosition: 'left' | 'center' | 'right';
  logoHeight: number;
  showPageNumbers?: boolean;
  pageNumberPosition?: ContractPageNumberPosition;
  pageNumberFormat?: ContractPageNumberFormat;
  showFooter?: boolean;
  footerText?: string;
  footerAlign?: 'left' | 'center' | 'right';
  footerScope?: 'all_pages' | 'selected_pages';
  footerPageIds?: string[];
  signPlace?: ContractSignPlaceConfig;
}

export interface ContractDocument {
  id: string;
  name: string;
  templateId?: string;
  templateName?: string;
  updatedAt: number;
  style: ContractStyle;
  fields: ContractField[];
  pages: ContractPage[];
}

export interface ContractTemplate {
  id: string;
  name: string;
  description: string;
  category: string;
  isBuiltIn?: boolean;
  updatedAt: number;
  style: ContractStyle;
  fields: ContractField[];
  pages: ContractPage[];
}
