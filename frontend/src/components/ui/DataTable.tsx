import React, { useEffect, useState } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
  type RowSelectionState,
  type ColumnFiltersState,
} from '@tanstack/react-table';
import {
  FiSearch,
  FiChevronLeft,
  FiChevronRight,
  FiChevronsLeft,
  FiChevronsRight,
  FiArrowUp,
  FiArrowDown,
  FiX,
} from 'react-icons/fi';
import { Select } from './Select';
import { DataTableSkeletonRows } from './Skeleton';

interface DataTableColumnMeta {
  align?: 'left' | 'center' | 'right';
  width?: string;
  minWidth?: string;
  maxWidth?: string;
  nowrap?: boolean;
}

interface DataTableProps<TData> {
  data: TData[];
  columns: ColumnDef<TData, any>[];
  getRowId?: (row: TData) => string;
  isLoading?: boolean;
  isRefreshing?: boolean;
  loadingText?: string;
  skeletonRowAvatar?: boolean;
  emptyContent?: React.ReactNode;
  searchPlaceholder?: string;
  enableSearch?: boolean;
  enableRowSelection?: boolean;
  onSelectedRowsChange?: (rows: TData[]) => void;
  toolbarLeft?: React.ReactNode;
  toolbarRight?: React.ReactNode;
  columnFilters?: ColumnFiltersState;
  defaultPageSize?: number;
  pageSizeOptions?: number[];
  minTableWidth?: string;
  resetSelectionKey?: unknown;
}

export function DataTable<TData>({
  data,
  columns,
  getRowId,
  isLoading = false,
  isRefreshing = false,
  loadingText = 'Loading records...',
  skeletonRowAvatar = true,
  emptyContent,
  searchPlaceholder = 'Search...',
  enableSearch = true,
  enableRowSelection = false,
  onSelectedRowsChange,
  toolbarLeft,
  toolbarRight,
  columnFilters,
  defaultPageSize = 10,
  pageSizeOptions = [10, 25, 50, 100],
  minTableWidth = '740px',
  resetSelectionKey,
}: DataTableProps<TData>) {
  const [globalFilter, setGlobalFilter] = useState('');
  const [sorting, setSorting] = useState<SortingState>([]);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [pagination, setPagination] = useState({
    pageIndex: 0,
    pageSize: defaultPageSize,
  });

  useEffect(() => {
    setRowSelection({});
  }, [resetSelectionKey]);

  const tableColumns = React.useMemo<ColumnDef<TData, any>[]>(() => {
    if (!enableRowSelection) return columns;
    const selectCol: ColumnDef<TData, any> = {
      id: '__select__',
      size: 48,
      enableSorting: false,
      enableGlobalFilter: false,
      meta: { width: '48px', minWidth: '48px', align: 'center', nowrap: true } satisfies DataTableColumnMeta,
      header: ({ table }) => (
        <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
          <input
            type="checkbox"
            checked={table.getIsAllPageRowsSelected()}
            ref={(el) => {
              if (el) el.indeterminate = table.getIsSomePageRowsSelected() && !table.getIsAllPageRowsSelected();
            }}
            onChange={table.getToggleAllPageRowsSelectedHandler()}
            aria-label="Select all rows on page"
            style={{ width: '15px', height: '15px', margin: 0, cursor: 'pointer', accentColor: 'var(--accent-primary, #3B82F6)' }}
          />
        </div>
      ),
      cell: ({ row }) => (
        <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
          <input
            type="checkbox"
            checked={row.getIsSelected()}
            disabled={!row.getCanSelect()}
            onChange={row.getToggleSelectedHandler()}
            aria-label="Select row"
            style={{ width: '15px', height: '15px', margin: 0, cursor: 'pointer', accentColor: 'var(--accent-primary, #3B82F6)' }}
          />
        </div>
      ),
    };
    return [selectCol, ...columns];
  }, [columns, enableRowSelection]);

  const table = useReactTable({
    data,
    columns: tableColumns,
    getRowId,
    state: {
      globalFilter,
      sorting,
      rowSelection,
      pagination,
      ...(columnFilters !== undefined ? { columnFilters } : {}),
    },
    enableRowSelection,
    onGlobalFilterChange: (updater) => {
      setGlobalFilter(updater);
      setPagination((prev) => ({ ...prev, pageIndex: 0 }));
    },
    onSortingChange: setSorting,
    onRowSelectionChange: setRowSelection,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  useEffect(() => {
    if (!onSelectedRowsChange) return;
    const selected = table.getSelectedRowModel().rows.map((r) => r.original);
    onSelectedRowsChange(selected);
  }, [rowSelection, data]);

  // Keep pageIndex within bounds when filtering or deleting
  const pageCount = table.getPageCount();
  useEffect(() => {
    if (pageCount > 0 && pagination.pageIndex >= pageCount) {
      setPagination((prev) => ({ ...prev, pageIndex: Math.max(0, pageCount - 1) }));
    }
  }, [pageCount, pagination.pageIndex]);

  const filteredTotal = table.getFilteredRowModel().rows.length;
  const pageRows = table.getRowModel().rows;
  const startIdx = filteredTotal === 0 ? 0 : pagination.pageIndex * pagination.pageSize + 1;
  const endIdx = Math.min(filteredTotal, (pagination.pageIndex + 1) * pagination.pageSize);

  return (
    <div className="ea-dt-root" style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem', width: '100%' }}>
      {/* Search & Filter Toolbar */}
      {(enableSearch || toolbarLeft || toolbarRight) && (
        <div
          className="ea-dt-toolbar"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.65rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap', flex: '1 1 280px' }}>
            {enableSearch && (
              <div
                className="ea-dt-search-pill"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  padding: '0 0.875rem',
                  height: '36px',
                  borderRadius: '9999px',
                  border: '0.5px solid var(--border-color)',
                  backgroundColor: 'rgba(118, 118, 128, 0.14)',
                  minWidth: '220px',
                  flex: '1 1 240px',
                  maxWidth: '380px',
                  transition: 'border-color 0.16s ease, box-shadow 0.16s ease, background-color 0.16s ease',
                }}
              >
                <FiSearch style={{ color: 'var(--text-muted)', fontSize: '0.875rem', flexShrink: 0 }} />
                <input
                  type="text"
                  value={globalFilter}
                  onChange={(e) => {
                    setGlobalFilter(e.target.value);
                    setPagination((prev) => ({ ...prev, pageIndex: 0 }));
                  }}
                  placeholder={searchPlaceholder}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.8125rem',
                    letterSpacing: '-0.008em',
                    outline: 'none',
                    width: '100%',
                  }}
                />
                {globalFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setGlobalFilter('');
                      setPagination((prev) => ({ ...prev, pageIndex: 0 }));
                    }}
                    title="Clear search"
                    style={{
                      background: 'rgba(120, 120, 128, 0.24)',
                      border: 'none',
                      borderRadius: '9999px',
                      width: '18px',
                      height: '18px',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 0,
                      flexShrink: 0,
                    }}
                  >
                    <FiX size={11} />
                  </button>
                )}
              </div>
            )}
            {toolbarLeft}
          </div>

          {toolbarRight && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              {toolbarRight}
            </div>
          )}
        </div>
      )}

      {/* Table Container */}
      <div
        className="ea-dt-table-card"
        style={{
          width: '100%',
          backgroundColor: 'var(--bg-surface)',
          border: '0.5px solid var(--border-color)',
          borderRadius: '16px',
          boxShadow: 'var(--shadow-sm)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
        }}
      >
        {(isLoading || isRefreshing) && (
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: '2px',
              zIndex: 4,
              background: 'linear-gradient(90deg, transparent 0%, var(--accent-primary) 50%, transparent 100%)',
              backgroundSize: '200% 100%',
              animation: 'eaSkeletonShimmer 1.2s ease-in-out infinite',
            }}
          />
        )}
        <div style={{ width: '100%', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: minTableWidth }}>
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id} style={{ backgroundColor: 'rgba(118, 118, 128, 0.08)', borderBottom: '0.5px solid var(--border-color)' }}>
                  {hg.headers.map((header) => {
                    const canSort = header.column.getCanSort();
                    const sorted = header.column.getIsSorted();
                    const meta = (header.column.columnDef.meta || {}) as DataTableColumnMeta;
                    const isSelect = header.id === '__select__';
                    return (
                      <th
                        key={header.id}
                        onClick={canSort ? header.column.getToggleSortingHandler() : undefined}
                        style={{
                          padding: isSelect ? '0.78rem 0.5rem' : '0.78rem 1.05rem',
                          fontSize: '0.71875rem',
                          fontWeight: 600,
                          letterSpacing: '-0.005em',
                          color: sorted ? 'var(--accent-primary)' : 'var(--text-secondary)',
                          width: meta.width || (isSelect ? '48px' : undefined),
                          minWidth: meta.minWidth,
                          maxWidth: meta.maxWidth,
                          textAlign: meta.align || (isSelect ? 'center' : 'left'),
                          cursor: canSort ? 'pointer' : 'default',
                          userSelect: 'none',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {header.isPlaceholder ? null : (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.3rem',
                            }}
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            {sorted === 'asc' && <FiArrowUp size={12} />}
                            {sorted === 'desc' && <FiArrowDown size={12} />}
                          </span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>

            <tbody style={{ opacity: isRefreshing && pageRows.length > 0 ? 0.78 : 1, transition: 'opacity 0.18s ease' }}>
              {isLoading && pageRows.length === 0 ? (
                <>
                  <tr style={{ borderBottom: '1px solid var(--border-color)', backgroundColor: 'rgba(var(--accent-rgb), 0.05)' }}>
                    <td
                      colSpan={tableColumns.length}
                      style={{ padding: '0.55rem 1rem', fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-secondary)' }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                        <span
                          style={{
                            width: '7px',
                            height: '7px',
                            borderRadius: '999px',
                            backgroundColor: 'var(--accent-primary)',
                            display: 'inline-block',
                          }}
                        />
                        {loadingText}
                      </span>
                    </td>
                  </tr>
                  <DataTableSkeletonRows
                    columnsCount={tableColumns.length}
                    rowsCount={Math.min(6, Math.max(4, pagination.pageSize))}
                    showRowAvatar={skeletonRowAvatar}
                  />
                </>
              ) : pageRows.length === 0 ? null : (
                pageRows.map((row) => {
                  const isSel = row.getIsSelected();
                  return (
                    <tr
                      key={row.id}
                      className="ea-dt-row"
                      data-selected={isSel ? 'true' : 'false'}
                      style={{
                        borderBottom: '0.5px solid var(--border-color)',
                        backgroundColor: isSel ? 'var(--accent-primary-alpha)' : 'transparent',
                        transition: 'background-color 0.14s ease',
                      }}
                    >
                      {row.getVisibleCells().map((cell) => {
                        const meta = (cell.column.columnDef.meta || {}) as DataTableColumnMeta;
                        const isSelect = cell.column.id === '__select__';
                        return (
                          <td
                            key={cell.id}
                            style={{
                              padding: isSelect ? '0.8rem 0.5rem' : '0.8rem 1.05rem',
                              width: meta.width || (isSelect ? '48px' : undefined),
                              minWidth: meta.minWidth,
                              maxWidth: meta.maxWidth,
                              textAlign: meta.align || (isSelect ? 'center' : 'left'),
                              whiteSpace: meta.nowrap ? 'nowrap' : undefined,
                              verticalAlign: 'middle',
                            }}
                          >
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {!isLoading && pageRows.length === 0 && (
          <div style={{ padding: '4rem 1.5rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.875rem', width: '100%', boxSizing: 'border-box' }}>
            {emptyContent || 'No matching records found.'}
          </div>
        )}

        {/* Pagination Footer */}
        <div
          className="ea-dt-footer"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
            padding: '0.72rem 1.05rem',
            backgroundColor: 'rgba(118, 118, 128, 0.06)',
            borderTop: '0.5px solid var(--border-color)',
            fontSize: '0.75rem',
            color: 'var(--text-secondary)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
            <span>
              Showing <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{startIdx}</strong>–
              <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{endIdx}</strong> of{' '}
              <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{filteredTotal}</strong>
            </span>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', color: 'var(--text-muted)' }}>
              <span>Rows</span>
              <Select
                className="ea-dt-rows-select"
                options={pageSizeOptions.map((sz) => ({ value: String(sz), label: String(sz) }))}
                value={String(pagination.pageSize)}
                onChange={(val) => {
                  setPagination({ pageIndex: 0, pageSize: Number(val) });
                }}
                width="86px"
                height="30px"
              />
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <button
              type="button"
              className="ea-dt-page-btn"
              onClick={() => table.setPageIndex(0)}
              disabled={!table.getCanPreviousPage()}
              title="First page"
            >
              <FiChevronsLeft size={14} />
            </button>
            <button
              type="button"
              className="ea-dt-page-btn"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
              title="Previous page"
            >
              <FiChevronLeft size={14} />
            </button>

            <span style={{ padding: '0 0.55rem', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
              Page {pageCount === 0 ? 0 : pagination.pageIndex + 1} / {pageCount}
            </span>
            {isRefreshing && (
              <span style={{ marginLeft: '0.4rem', fontSize: '0.72rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                {loadingText}
              </span>
            )}

            <button
              type="button"
              className="ea-dt-page-btn"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
              title="Next page"
            >
              <FiChevronRight size={14} />
            </button>
            <button
              type="button"
              className="ea-dt-page-btn"
              onClick={() => table.setPageIndex(Math.max(0, pageCount - 1))}
              disabled={!table.getCanNextPage()}
              title="Last page"
            >
              <FiChevronsRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
