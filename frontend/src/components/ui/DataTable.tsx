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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem', width: '100%' }}>
      {/* Search & Filter Toolbar */}
      {(enableSearch || toolbarLeft || toolbarRight) && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.65rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', flex: '1 1 280px' }}>
            {enableSearch && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  padding: '0 0.7rem',
                  height: '34px',
                  borderRadius: '0.5rem',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-surface)',
                  minWidth: '210px',
                  flex: '1 1 210px',
                  maxWidth: '340px',
                }}
              >
                <FiSearch style={{ color: 'var(--text-muted)', fontSize: '0.85rem', flexShrink: 0 }} />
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
                    fontSize: '0.78125rem',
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
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--text-muted)',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      padding: 0,
                    }}
                  >
                    <FiX size={13} />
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
        style={{
          width: '100%',
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-color)',
          borderRadius: '0.75rem',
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
              background: 'linear-gradient(90deg, transparent 0%, rgba(59,130,246,0.9) 50%, transparent 100%)',
              backgroundSize: '200% 100%',
              animation: 'eaSkeletonShimmer 1.2s ease-in-out infinite',
            }}
          />
        )}
        <div style={{ width: '100%', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: minTableWidth }}>
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id} style={{ backgroundColor: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)' }}>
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
                          padding: isSelect ? '0.8rem 0.5rem' : '0.8rem 1rem',
                          fontSize: '0.75rem',
                          fontWeight: 500,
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
                  <tr style={{ borderBottom: '1px solid var(--border-color)', backgroundColor: 'rgba(59, 130, 246, 0.04)' }}>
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
                            backgroundColor: '#3B82F6',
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
              ) : pageRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={tableColumns.length}
                    style={{ padding: '3.25rem 1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.875rem' }}
                  >
                    {emptyContent || 'No matching records found.'}
                  </td>
                </tr>
              ) : (
                pageRows.map((row) => {
                  const isSel = row.getIsSelected();
                  return (
                    <tr
                      key={row.id}
                      style={{
                        borderBottom: '1px solid var(--border-color)',
                        backgroundColor: isSel ? 'rgba(59, 130, 246, 0.06)' : 'transparent',
                        transition: 'background-color 0.15s ease',
                      }}
                    >
                      {row.getVisibleCells().map((cell) => {
                        const meta = (cell.column.columnDef.meta || {}) as DataTableColumnMeta;
                        const isSelect = cell.column.id === '__select__';
                        return (
                          <td
                            key={cell.id}
                            style={{
                              padding: isSelect ? '0.75rem 0.5rem' : '0.75rem 1rem',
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

        {/* Pagination Footer */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
            padding: '0.75rem 1rem',
            backgroundColor: 'var(--bg-secondary)',
            borderTop: '1px solid var(--border-color)',
            fontSize: '0.75rem',
            color: 'var(--text-secondary)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <span>
              Showing <strong style={{ color: 'var(--text-primary)' }}>{startIdx}</strong>–
              <strong style={{ color: 'var(--text-primary)' }}>{endIdx}</strong> of{' '}
              <strong style={{ color: 'var(--text-primary)' }}>{filteredTotal}</strong>
            </span>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', color: 'var(--text-muted)' }}>
              <span>Rows:</span>
              <Select
                options={pageSizeOptions.map((sz) => ({ value: String(sz), label: String(sz) }))}
                value={String(pagination.pageSize)}
                onChange={(val) => {
                  setPagination({ pageIndex: 0, pageSize: Number(val) });
                }}
                width="74px"
                height="28px"
              />
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
            <button
              type="button"
              onClick={() => table.setPageIndex(0)}
              disabled={!table.getCanPreviousPage()}
              title="First page"
              style={{
                height: '28px',
                width: '28px',
                borderRadius: '0.375rem',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: table.getCanPreviousPage() ? 'pointer' : 'not-allowed',
                opacity: table.getCanPreviousPage() ? 1 : 0.45,
              }}
            >
              <FiChevronsLeft size={14} />
            </button>
            <button
              type="button"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
              title="Previous page"
              style={{
                height: '28px',
                width: '28px',
                borderRadius: '0.375rem',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: table.getCanPreviousPage() ? 'pointer' : 'not-allowed',
                opacity: table.getCanPreviousPage() ? 1 : 0.45,
              }}
            >
              <FiChevronLeft size={14} />
            </button>

            <span style={{ padding: '0 0.5rem', fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-primary)' }}>
              Page {pageCount === 0 ? 0 : pagination.pageIndex + 1} / {pageCount}
            </span>
            {isRefreshing && (
              <span style={{ marginLeft: '0.5rem', fontSize: '0.72rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                {loadingText}
              </span>
            )}

            <button
              type="button"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
              title="Next page"
              style={{
                height: '28px',
                width: '28px',
                borderRadius: '0.375rem',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: table.getCanNextPage() ? 'pointer' : 'not-allowed',
                opacity: table.getCanNextPage() ? 1 : 0.45,
              }}
            >
              <FiChevronRight size={14} />
            </button>
            <button
              type="button"
              onClick={() => table.setPageIndex(Math.max(0, pageCount - 1))}
              disabled={!table.getCanNextPage()}
              title="Last page"
              style={{
                height: '28px',
                width: '28px',
                borderRadius: '0.375rem',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: table.getCanNextPage() ? 'pointer' : 'not-allowed',
                opacity: table.getCanNextPage() ? 1 : 0.45,
              }}
            >
              <FiChevronsRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
