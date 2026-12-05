import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  Briefcase,
  FileText,
  HandCoins,
  Info,
  Search,
  Users,
  X
} from 'lucide-react'
import EmptyDataCard from '../../../components/EmptyDataCard'
import { LoadingSkeleton, SkeletonDetail, SkeletonMetricGrid, SkeletonTableRows } from '../../../components/SkeletonUI'
import MotionButton from '../../../components/MotionButton'
import { modalMotionProps, overlayMotionProps } from '../../../components/motionProps'
import { useDebouncedValue, useLatestAbortController } from '../../../utils/useApiRequest'
import { apiFetch as fetch, getAuthValue } from '../../../utils/authStorage'
import { readJsonResponse } from '../../../utils/api'
import { handleApiError } from '../../../utils/toast'
import { formatDateMMDDYYYY } from '../../../utils/formatters'
import { API_BASE_URL } from '../../../config/urls'
import { API_ENDPOINTS } from '../../../config/api-endpoints'
import { ROLES } from '../../../constants/roles'
import { REPORT_COLUMNS, REPORT_AMOUNT_COLUMN_KEYS, getReportPopoverPosition } from '../../reports/reportColumns'
import DashboardMobile from '../../../../Mobile/src/pages/Dashboard/DashboardMobile'

const REPORT_COLUMN_INFO = {
  invoiceAmount: 'Total Invoice Amount',
  paidAmount: 'Total Invoice Paid Amount',
  balance: 'Total Invoice Balance Amount'
}

const EMPTY_TOTALS = {
  totalInvAmount: 0,
  totalInvAmountPaid: 0,
  totalInvBalance: 0
}

const INITIAL_SUMMARY = {
  totalCustomers: 0,
  totalVendors: 0,
  monthlySalesInvoices: 0,
  monthlySalesPayments: 0,
  salesOutstanding: 0,
  monthlyPurchaseInvoices: 0,
  monthlyPurchasePayments: 0,
  purchaseOutstanding: 0,
  totalSaleInvoiceRows: 0,
  totalSalePaymentRows: 0,
  totalPurchaseInvoiceRows: 0,
  totalPurchasePaymentRows: 0
}

function MetricCard({ label, value, subtitle, icon, accentColor, softBg, loading }) {
  return (
    <div className="card metric-card">
      <div className="metric-card-row">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="metric-card-label">{label}</div>
          <div className="metric-card-value">{loading ? '...' : value}</div>
          <div className="metric-card-sub">{subtitle}</div>
        </div>
        <div
          className="metric-card-icon"
          style={{ background: softBg, color: accentColor }}
          aria-hidden="true"
        >
          {icon}
        </div>
      </div>
    </div>
  )
}

function Dashboard() {
  const [summaryLoading, setSummaryLoading] = useState(true)
  const [customerOverviewLoading, setCustomerOverviewLoading] = useState(true)
  const [vendorOverviewLoading, setVendorOverviewLoading] = useState(true)
  const [overviewViewType, setOverviewViewType] = useState('customers')
  const [summary, setSummary] = useState(INITIAL_SUMMARY)
  const [customerOverviewSearch, setCustomerOverviewSearch] = useState('')
  const [vendorOverviewSearch, setVendorOverviewSearch] = useState('')
  const debouncedCustomerOverviewSearch = useDebouncedValue(customerOverviewSearch)
  const debouncedVendorOverviewSearch = useDebouncedValue(vendorOverviewSearch)
  const startCustomerOverviewRequest = useLatestAbortController()
  const startVendorOverviewRequest = useLatestAbortController()
  const [customerOverview, setCustomerOverview] = useState([])
  const [vendorOverview, setVendorOverview] = useState([])

  const [customerModalOpen, setCustomerModalOpen] = useState(false)
  const [customerModalLoading, setCustomerModalLoading] = useState(false)
  const [customerModalSalesLoading, setCustomerModalSalesLoading] = useState(false)
  const [customerModalCustomerId, setCustomerModalCustomerId] = useState(null)
  const [customerModalProfile, setCustomerModalProfile] = useState(null)
  const [customerModalSalesRows, setCustomerModalSalesRows] = useState([])
  const [customerModalSalesColumns, setCustomerModalSalesColumns] = useState(REPORT_COLUMNS)
  const [customerModalSalesInfoColumn, setCustomerModalSalesInfoColumn] = useState(null)
  const [customerModalSalesTotals, setCustomerModalSalesTotals] = useState(EMPTY_TOTALS)
  const [customerModalSalesPage, setCustomerModalSalesPage] = useState(1)
  const [customerModalSalesTotalPages, setCustomerModalSalesTotalPages] = useState(1)

  const isAdmin = (getAuthValue('userRole') || '').toLowerCase() === ROLES.admin

  const fetchDashboardSummary = useCallback(async () => {
    setSummaryLoading(true)
    try {
      const response = await fetch(`${API_BASE_URL}${API_ENDPOINTS.dashboard.summary}`)
      const data = await readJsonResponse(response, 'Error fetching dashboard summary')
      setSummary({
        totalCustomers: Number(data.totalCustomers) || 0,
        totalVendors: Number(data.totalVendors) || 0,
        monthlySalesInvoices: Number(data.monthlySalesInvoices) || 0,
        monthlySalesPayments: Number(data.monthlySalesPayments) || 0,
        salesOutstanding: Number(data.salesOutstanding) || 0,
        monthlyPurchaseInvoices: Number(data.monthlyPurchaseInvoices) || 0,
        monthlyPurchasePayments: Number(data.monthlyPurchasePayments) || 0,
        purchaseOutstanding: Number(data.purchaseOutstanding) || 0,
        totalSaleInvoiceRows: Number(data.totalSaleInvoiceRows) || 0,
        totalSalePaymentRows: Number(data.totalSalePaymentRows) || 0,
        totalPurchaseInvoiceRows: Number(data.totalPurchaseInvoiceRows) || 0,
        totalPurchasePaymentRows: Number(data.totalPurchasePaymentRows) || 0
      })
    } catch (err) {
      handleApiError(err, 'Error fetching dashboard summary')
      setSummary(INITIAL_SUMMARY)
    } finally {
      setSummaryLoading(false)
    }
  }, [])

  const fetchCustomerOverview = useCallback(async (search = '') => {
    const request = startCustomerOverviewRequest()
    setCustomerOverviewLoading(true)
    try {
      const url = new URL(`${API_BASE_URL}${API_ENDPOINTS.dashboard.customerOverview}`, window.location.origin)
      url.searchParams.set('limit', '100')
      if (search.trim()) url.searchParams.set('search', search.trim())
      const response = await fetch(url.toString(), { signal: request.signal })
      const data = await readJsonResponse(response, 'Error fetching customer overview')
      if (request.signal.aborted) return
      setCustomerOverview(data.customers || [])
    } catch (err) {
      if (!request.signal.aborted) {
        handleApiError(err, 'Error fetching customer overview')
        setCustomerOverview([])
      }
    } finally {
      if (!request.signal.aborted) setCustomerOverviewLoading(false)
    }
  }, [startCustomerOverviewRequest])

  const fetchVendorOverview = useCallback(async (search = '') => {
    const request = startVendorOverviewRequest()
    setVendorOverviewLoading(true)
    try {
      const url = new URL(`${API_BASE_URL}${API_ENDPOINTS.dashboard.vendorOverview}`, window.location.origin)
      url.searchParams.set('limit', '100')
      if (search.trim()) url.searchParams.set('search', search.trim())
      const response = await fetch(url.toString(), { signal: request.signal })
      const data = await readJsonResponse(response, 'Error fetching vendor overview')
      if (request.signal.aborted) return
      setVendorOverview(data.vendors || [])
    } catch (err) {
      if (!request.signal.aborted) {
        handleApiError(err, 'Error fetching vendor overview')
        setVendorOverview([])
      }
    } finally {
      if (!request.signal.aborted) setVendorOverviewLoading(false)
    }
  }, [startVendorOverviewRequest])

  useEffect(() => {
    fetchDashboardSummary()
  }, [fetchDashboardSummary])

  useEffect(() => {
    fetchCustomerOverview(debouncedCustomerOverviewSearch)
  }, [debouncedCustomerOverviewSearch, fetchCustomerOverview])

  useEffect(() => {
    fetchVendorOverview(debouncedVendorOverviewSearch)
  }, [debouncedVendorOverviewSearch, fetchVendorOverview])

  const formatMoney = (value, fractionDigits = 2) =>
    Number(value || 0).toLocaleString('en-US', {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits
    })

  const statusBadgeStyle = (status) => {
    if (status === 'Paid') return { color: 'var(--success)' }
    if (status === 'Partial') return { color: 'var(--info)' }
    return { color: 'var(--warning)' }
  }

  const toggleCustomerModalSalesInfo = (event, key) => {
    if (customerModalSalesInfoColumn?.key === key) {
      setCustomerModalSalesInfoColumn(null)
      return
    }
    const anchor = event.currentTarget
    setCustomerModalSalesInfoColumn({
      key,
      anchor,
      ...getReportPopoverPosition(anchor.getBoundingClientRect())
    })
  }

  useEffect(() => {
    const anchor = customerModalSalesInfoColumn?.anchor
    if (!anchor) return

    const updatePosition = () => {
      if (!anchor.isConnected) {
        setCustomerModalSalesInfoColumn(null)
        return
      }
      setCustomerModalSalesInfoColumn((current) => (current?.anchor === anchor
        ? { ...current, ...getReportPopoverPosition(anchor.getBoundingClientRect()) }
        : current))
    }

    window.addEventListener('scroll', updatePosition, true)
    window.addEventListener('resize', updatePosition)
    return () => {
      window.removeEventListener('scroll', updatePosition, true)
      window.removeEventListener('resize', updatePosition)
    }
  }, [customerModalSalesInfoColumn])

  const closeCustomerModal = useCallback(() => {
    setCustomerModalOpen(false)
    setCustomerModalCustomerId(null)
    setCustomerModalProfile(null)
    setCustomerModalSalesRows([])
    setCustomerModalSalesTotals(EMPTY_TOTALS)
    setCustomerModalSalesPage(1)
    setCustomerModalSalesTotalPages(1)
    setCustomerModalLoading(false)
    setCustomerModalSalesLoading(false)
    setCustomerModalSalesInfoColumn(null)
  }, [])

  useEffect(() => {
    if (!customerModalOpen) return
    const onKeyDown = (event) => {
      if (event.key === 'Escape') closeCustomerModal()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [customerModalOpen, closeCustomerModal])

  const fetchCustomerModalSales = async ({ customerId, page }) => {
    setCustomerModalSalesLoading(true)
    try {
      const url = new URL(`${API_BASE_URL}${API_ENDPOINTS.reports}/sales`, window.location.origin)
      url.searchParams.set('customerId', customerId)
      url.searchParams.set('page', String(page))
      url.searchParams.set('limit', '25')
      const response = await fetch(url.toString())
      const data = await readJsonResponse(response, 'Error fetching customer sales report')
      setCustomerModalSalesRows(data.rows || [])
      setCustomerModalSalesColumns(REPORT_COLUMNS)
      setCustomerModalSalesTotals(data.totals || EMPTY_TOTALS)
      setCustomerModalSalesPage(Number(data.page) || 1)
      setCustomerModalSalesTotalPages(Number(data.totalPages) || 1)
    } catch (err) {
      handleApiError(err, 'Error fetching customer sales report')
      setCustomerModalSalesRows([])
      setCustomerModalSalesTotals(EMPTY_TOTALS)
      setCustomerModalSalesPage(1)
      setCustomerModalSalesTotalPages(1)
    } finally {
      setCustomerModalSalesLoading(false)
    }
  }

  const openCustomerModal = async (customerRow) => {
    const mongoCustomerId = customerRow?.customerId
    setCustomerModalOpen(true)
    setCustomerModalCustomerId(mongoCustomerId)
    setCustomerModalProfile(null)
    setCustomerModalSalesRows([])
    setCustomerModalSalesTotals(EMPTY_TOTALS)
    setCustomerModalSalesPage(1)
    setCustomerModalSalesTotalPages(1)
    setCustomerModalLoading(true)
    try {
      const url = new URL(`${API_BASE_URL}${API_ENDPOINTS.customers}`, window.location.origin)
      url.searchParams.set('page', '1')
      url.searchParams.set('limit', '1')
      if (customerRow?.id) url.searchParams.set('search', customerRow.id)
      else if (customerRow?.customerName) url.searchParams.set('search', customerRow.customerName)
      const response = await fetch(url.toString())
      const data = await readJsonResponse(response, 'Error fetching customer profile')
      setCustomerModalProfile((data.customers && data.customers[0]) || null)
    } catch (err) {
      handleApiError(err, 'Error fetching customer profile')
      setCustomerModalProfile(null)
    } finally {
      setCustomerModalLoading(false)
    }

    fetchCustomerModalSales({ customerId: mongoCustomerId, page: 1 })
  }

  const customerDisplayName = (customer) => {
    if (!customer) return 'Customer'
    const baseName =
      customer.customerName ||
      `${customer.firstName || ''} ${customer.lastName || ''}`.replace(/\s+/g, ' ').trim() ||
      'Customer'
    return customer.id ? `${baseName} (${customer.id})` : baseName
  }

  const metricCards = [
    {
      label: 'Total Customers',
      value: summary.totalCustomers,
      subtitle: 'Active accounts',
      icon: <Users size={18} />,
      accentColor: 'var(--info)',
      softBg: 'var(--info-soft)'
    },
    {
      label: 'Total Vendors',
      value: summary.totalVendors,
      subtitle: 'Active vendors',
      icon: <Briefcase size={18} />,
      accentColor: 'var(--success)',
      softBg: 'var(--success-soft)'
    },
    {
      label: 'Last 30 Days Sales Invoices',
      value: `$${formatMoney(summary.monthlySalesInvoices, 0)}`,
      subtitle: 'Total value',
      icon: <FileText size={18} />,
      accentColor: 'var(--success)',
      softBg: 'var(--success-soft)'
    },
    {
      label: 'Last 30 Days Sales Payments',
      value: `$${formatMoney(summary.monthlySalesPayments, 0)}`,
      subtitle: 'Total received',
      icon: <HandCoins size={18} />,
      accentColor: 'var(--primary)',
      softBg: 'var(--primary-light)'
    },
    {
      label: 'Last 30 Days Sales Outstanding',
      value: `$${formatMoney(summary.salesOutstanding, 0)}`,
      subtitle: 'Pending receivables',
      icon: <AlertCircle size={18} />,
      accentColor: 'var(--warning)',
      softBg: 'var(--warning-soft)'
    },
    {
      label: 'Last 30 Days Purchase Invoices',
      value: `$${formatMoney(summary.monthlyPurchaseInvoices, 0)}`,
      subtitle: 'Total value',
      icon: <FileText size={18} />,
      accentColor: 'var(--info)',
      softBg: 'var(--info-soft)'
    },
    {
      label: 'Last 30 Days Purchase Payments',
      value: `$${formatMoney(summary.monthlyPurchasePayments, 0)}`,
      subtitle: 'Total paid',
      icon: <HandCoins size={18} />,
      accentColor: 'var(--danger)',
      softBg: 'var(--danger-soft)'
    },
    {
      label: 'Last 30 Days Purchase Outstanding',
      value: `$${formatMoney(summary.purchaseOutstanding, 0)}`,
      subtitle: 'Pending payables',
      icon: <AlertCircle size={18} />,
      accentColor: 'var(--danger)',
      softBg: 'var(--danger-soft)'
    },
    ...(isAdmin
      ? [
          ['Total Sale Invoice Rows', summary.totalSaleInvoiceRows],
          ['Total Sale Payment Rows', summary.totalSalePaymentRows],
          ['Total Purchase Invoice Rows', summary.totalPurchaseInvoiceRows],
          ['Total Purchase Payment Rows', summary.totalPurchasePaymentRows]
        ].map(([label, value]) => ({
          label,
          value,
          subtitle: 'All records',
          icon: <FileText size={18} />,
          accentColor: 'var(--info)',
          softBg: 'var(--info-soft)'
        }))
      : [])
  ]

  const isCustomersView = overviewViewType === 'customers'
  const activeSearchValue = isCustomersView ? customerOverviewSearch : vendorOverviewSearch
  const setActiveSearchValue = isCustomersView ? setCustomerOverviewSearch : setVendorOverviewSearch
  const activeLoading = isCustomersView ? customerOverviewLoading : vendorOverviewLoading
  const activeRows = isCustomersView ? customerOverview : vendorOverview

  return (
    <div className="dashboard-content dashboard-screen">
      <div className="dashboard-desktop-content">
        <LoadingSkeleton loading={summaryLoading} name="dashboard-summary" fallback={<SkeletonMetricGrid cards={isAdmin ? 12 : 8} />}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.85rem', marginBottom: '1rem' }}>
            {metricCards.map((card) => (
              <MetricCard
                key={card.label}
                label={card.label}
                value={card.value}
                subtitle={card.subtitle}
                icon={card.icon}
                accentColor={card.accentColor}
                softBg={card.softBg}
                loading={summaryLoading}
              />
            ))}
          </div>
        </LoadingSkeleton>

        <div className="card" style={{ marginBottom: '1rem', padding: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
            <div className="segmented-control" role="tablist" aria-label="Account overview">
              <button
                type="button"
                role="tab"
                aria-selected={isCustomersView}
                onClick={() => setOverviewViewType('customers')}
                className={`segmented-tab ${isCustomersView ? 'active' : ''}`}
              >
                Customers
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={!isCustomersView}
                onClick={() => setOverviewViewType('vendors')}
                className={`segmented-tab ${!isCustomersView ? 'active' : ''}`}
              >
                Vendors
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                background: 'var(--bg-main)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: '0.4rem 0.65rem',
                width: 'min(260px, 100%)',
                marginLeft: 'auto'
              }}
            >
              <Search size={14} color="var(--text-muted)" style={{ marginRight: '0.45rem', flexShrink: 0 }} />
              <input
                type="text"
                placeholder={isCustomersView ? 'Search customers...' : 'Search vendors...'}
                aria-label={isCustomersView ? 'Search customers' : 'Search vendors'}
                value={activeSearchValue}
                onChange={(e) => setActiveSearchValue(e.target.value)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  outline: 'none',
                  width: '100%',
                  fontSize: '0.825rem',
                  color: 'var(--text-header)'
                }}
              />
              {activeSearchValue && (
                <button
                  type="button"
                  onClick={() => setActiveSearchValue('')}
                  aria-label="Clear search"
                  style={{ color: 'var(--text-muted)', display: 'inline-flex', padding: 2 }}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          <div style={{ marginTop: '1rem', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem', tableLayout: 'fixed' }}>
              <thead>
                <tr style={{ borderBottom: '2px solid var(--border)' }}>
                  <th style={{ textAlign: 'left', padding: '0.9rem 0.75rem', color: 'var(--text-header)', fontWeight: 800, width: '20%', overflow: 'hidden', textOverflow: 'ellipsis' }}>Company Name</th>
                  <th style={{ textAlign: 'center', padding: '0.9rem 0.75rem', color: 'var(--text-header)', fontWeight: 800, width: '20%', overflow: 'hidden', textOverflow: 'ellipsis' }}>{isCustomersView ? 'Customer Name' : 'Vendor Name'}</th>
                  <th style={{ textAlign: 'center', padding: '0.9rem 0.75rem', color: 'var(--text-header)', fontWeight: 800, width: '20%', overflow: 'hidden', textOverflow: 'ellipsis' }}>Mobile</th>
                  <th style={{ textAlign: 'center', padding: '0.9rem 0.75rem', color: 'var(--text-header)', fontWeight: 800, width: '20%', overflow: 'hidden', textOverflow: 'ellipsis' }}>Email</th>
                  <th style={{ textAlign: 'right', padding: '0.9rem 0.75rem', color: 'var(--text-header)', fontWeight: 800, width: '20%', overflow: 'hidden', textOverflow: 'ellipsis' }}>Outstanding</th>
                </tr>
              </thead>
              <tbody>
                {activeLoading ? (
                  <SkeletonTableRows columns={['20%', '20%', '20%', '20%', '20%']} rows={5} />
                ) : activeRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ padding: '1.5rem' }}>
                      <EmptyDataCard />
                    </td>
                  </tr>
                ) : (
                  activeRows.map((row) => {
                    const rowId = isCustomersView ? row.customerId : row.vendorId
                    const fullName = isCustomersView
                      ? (row.customerName || `${row.firstName || ''} ${row.lastName || ''}`.replace(/\s+/g, ' ').trim())
                      : (row.vendorName || `${row.firstName || ''} ${row.lastName || ''}`.replace(/\s+/g, ' ').trim())
                    const rawAmount = Number(isCustomersView ? row.pendingAmount : row.payableAmount) || 0
                    const amountColor = rawAmount < 0
                      ? 'var(--success)'
                      : rawAmount > 0
                        ? (isCustomersView ? 'var(--warning)' : 'var(--danger)')
                        : 'var(--text-header)'

                    return (
                      <tr
                        key={String(rowId)}
                        onClick={isCustomersView ? () => openCustomerModal(row) : undefined}
                        style={{
                          borderBottom: '1px solid var(--border)',
                          cursor: isCustomersView ? 'pointer' : 'default'
                        }}
                      >
                        <td style={{ padding: '0.9rem 0.75rem', color: 'var(--text-header)', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {row.companyName || '-'}
                        </td>
                        <td style={{ padding: '0.9rem 0.75rem', textAlign: 'center', color: 'var(--text-header)', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {fullName || '-'}
                        </td>
                        <td style={{ padding: '0.9rem 0.75rem', textAlign: 'center', color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {row.contactNumber || '-'}
                        </td>
                        <td style={{ padding: '0.9rem 0.75rem', textAlign: 'center', color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {row.email || '-'}
                        </td>
                        <td style={{ padding: '0.9rem 0.75rem', textAlign: 'right', color: amountColor, fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          ${formatMoney(Math.abs(rawAmount), 2)}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <DashboardMobile
        isAdmin={isAdmin}
        summaryLoading={summaryLoading}
        totalCustomers={summary.totalCustomers}
        totalVendors={summary.totalVendors}
        monthlySalesInvoices={summary.monthlySalesInvoices}
        monthlySalesPayments={summary.monthlySalesPayments}
        salesOutstanding={summary.salesOutstanding}
        monthlyPurchaseInvoices={summary.monthlyPurchaseInvoices}
        monthlyPurchasePayments={summary.monthlyPurchasePayments}
        purchaseOutstanding={summary.purchaseOutstanding}
        totalSaleInvoiceRows={summary.totalSaleInvoiceRows}
        totalSalePaymentRows={summary.totalSalePaymentRows}
        totalPurchaseInvoiceRows={summary.totalPurchaseInvoiceRows}
        totalPurchasePaymentRows={summary.totalPurchasePaymentRows}
        formatMoney={formatMoney}
        overviewViewType={overviewViewType}
        setOverviewViewType={setOverviewViewType}
        customerOverviewSearch={customerOverviewSearch}
        setCustomerOverviewSearch={setCustomerOverviewSearch}
        vendorOverviewSearch={vendorOverviewSearch}
        setVendorOverviewSearch={setVendorOverviewSearch}
        customerOverview={customerOverview}
        vendorOverview={vendorOverview}
        customerOverviewLoading={customerOverviewLoading}
        vendorOverviewLoading={vendorOverviewLoading}
        onCustomerOpen={openCustomerModal}
      />

      <AnimatePresence>
        {customerModalOpen && (
          <motion.div
            className="modal-backdrop"
            {...overlayMotionProps}
            onClick={(e) => {
              if (e.target === e.currentTarget) closeCustomerModal()
            }}
          >
            <motion.div
              className="card modal-dialog modal-dialog-wide"
              role="dialog"
              aria-modal="true"
              aria-labelledby="customer-modal-title"
              {...modalMotionProps}
            >
              <div className="modal-header">
                <div id="customer-modal-title" className="modal-title">Profile Summary</div>
                <MotionButton
                  type="button"
                  onClick={closeCustomerModal}
                  className="icon-btn icon-btn-bordered"
                  title="Close"
                  aria-label="Close profile summary"
                >
                  <X size={18} />
                </MotionButton>
              </div>

              <div style={{ marginTop: '1rem' }}>
                {customerModalLoading ? (
                  <LoadingSkeleton loading name="dashboard-customer-profile" fallback={<SkeletonDetail rows={5} />} />
                ) : !customerModalProfile ? (
                  <div style={{ padding: '0.75rem', color: 'var(--text-muted)' }}>Customer profile not found.</div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
                    <div style={{ borderRadius: 10, padding: '0.75rem', background: 'var(--bg-main)' }}>
                      <div className="form-label">Name</div>
                      <div style={{ fontWeight: 800, color: 'var(--text-header)' }}>
                        {customerDisplayName(customerModalProfile)}
                      </div>
                    </div>
                    <div style={{ borderRadius: 10, padding: '0.75rem', background: 'var(--bg-main)' }}>
                      <div className="form-label">Contact</div>
                      <div style={{ fontWeight: 800, color: 'var(--text-header)' }}>
                        {customerModalProfile.contactNumber || '-'}
                      </div>
                    </div>
                    <div style={{ borderRadius: 10, padding: '0.75rem', background: 'var(--bg-main)' }}>
                      <div className="form-label">Email</div>
                      <div style={{ fontWeight: 800, color: 'var(--text-header)', wordBreak: 'break-word' }}>
                        {customerModalProfile.email || '-'}
                      </div>
                    </div>
                    <div style={{ borderRadius: 10, padding: '0.75rem', background: 'var(--bg-main)', gridColumn: '1 / -1' }}>
                      <div className="form-label">Address</div>
                      <div style={{ fontWeight: 700, color: 'var(--text-header)', whiteSpace: 'pre-wrap' }}>
                        {customerModalProfile.address || '-'}
                      </div>
                    </div>
                    <div style={{ borderRadius: 10, padding: '0.75rem', background: 'var(--bg-main)' }}>
                      <div className="form-label">Note</div>
                      <div style={{ fontWeight: 700, color: 'var(--text-header)', whiteSpace: 'pre-wrap' }}>
                        {customerModalProfile.note || '-'}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="modal-section">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
                  <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '1rem', background: 'var(--bg-main)' }}>
                    <div className="form-label">Total Inv Amount</div>
                    <div style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-header)' }}>
                      ${formatMoney(customerModalSalesTotals.totalInvAmount, 0)}
                    </div>
                  </div>
                  <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '1rem', background: 'var(--bg-main)' }}>
                    <div className="form-label">Total Inv Amount Paid</div>
                    <div style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--success)' }}>
                      ${formatMoney(customerModalSalesTotals.totalInvAmountPaid, 0)}
                    </div>
                  </div>
                  <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '1rem', background: 'var(--bg-main)' }}>
                    <div className="form-label">Total Inv Balance</div>
                    <div style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--danger)' }}>
                      ${formatMoney(customerModalSalesTotals.totalInvBalance, 0)}
                    </div>
                  </div>
                </div>

                <div style={{ marginTop: '1rem', overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                    <thead>
                      <tr style={{ borderBottom: '2px solid var(--border)' }}>
                        {customerModalSalesColumns.map((column) => (
                          <th
                            key={column.key}
                            style={{
                              position: 'relative',
                              textAlign: REPORT_AMOUNT_COLUMN_KEYS.has(column.key) ? 'right' : 'left',
                              padding: '0.75rem 0.5rem',
                              color: 'var(--text-header)',
                              fontWeight: 800,
                              verticalAlign: 'top'
                            }}
                          >
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                              {column.label}
                              {REPORT_COLUMN_INFO[column.key] && (
                                <button
                                  type="button"
                                  aria-label={`Information about ${column.label}`}
                                  aria-expanded={customerModalSalesInfoColumn?.key === column.key}
                                  onClick={(event) => toggleCustomerModalSalesInfo(event, column.key)}
                                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0, border: 0, background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer' }}
                                >
                                  <Info size={14} />
                                </button>
                              )}
                            </div>
                            {customerModalSalesInfoColumn?.key === column.key && createPortal(
                              <div role="tooltip" style={{ position: 'fixed', left: customerModalSalesInfoColumn.left, top: customerModalSalesInfoColumn.top, zIndex: 100001, width: 240, padding: '0.5rem 0.65rem', border: '1px solid var(--border)', borderRadius: '4px', background: 'var(--bg-card)', color: 'var(--text-main)', textAlign: 'left', fontSize: '0.78rem', fontWeight: 600, lineHeight: 1.35, boxShadow: '0 4px 14px rgba(0,0,0,0.16)' }}>
                                {REPORT_COLUMN_INFO[column.key]}
                              </div>,
                              document.body
                            )}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {customerModalSalesLoading ? (
                        <SkeletonTableRows columns={customerModalSalesColumns.length} rows={5} />
                      ) : customerModalSalesRows.length === 0 ? (
                        <tr>
                          <td colSpan={customerModalSalesColumns.length} style={{ padding: '1rem' }}>
                            <EmptyDataCard />
                          </td>
                        </tr>
                      ) : (
                        customerModalSalesRows.map((row) => (
                          <tr key={row._id} style={{ borderBottom: '1px solid var(--border)' }}>
                            {customerModalSalesColumns.map((column) => {
                              const value = row[column.key]
                              const displayValue = column.key === 'date'
                                ? formatDateMMDDYYYY(value)
                                : REPORT_AMOUNT_COLUMN_KEYS.has(column.key)
                                  ? `$${formatMoney(value, 2)}`
                                  : value || '-'
                              return (
                                <td
                                  key={column.key}
                                  style={{
                                    padding: '0.75rem 0.5rem',
                                    textAlign: REPORT_AMOUNT_COLUMN_KEYS.has(column.key) ? 'right' : 'left',
                                    color: column.key === 'status' ? statusBadgeStyle(row.status).color : 'var(--text-main)',
                                    fontWeight: column.key === 'status' ? 800 : 400,
                                    overflowWrap: column.key === 'companyName' || column.key === 'description' ? 'anywhere' : 'normal'
                                  }}
                                >
                                  {displayValue}
                                </td>
                              )
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {customerModalSalesTotalPages > 1 && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.9rem', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <MotionButton
                      type="button"
                      className="btn btn-secondary"
                      disabled={customerModalSalesPage <= 1 || customerModalSalesLoading}
                      onClick={() => {
                        const nextPage = Math.max(1, customerModalSalesPage - 1)
                        setCustomerModalSalesPage(nextPage)
                        fetchCustomerModalSales({ customerId: customerModalCustomerId, page: nextPage })
                      }}
                    >
                      Previous
                    </MotionButton>
                    <MotionButton
                      type="button"
                      className="btn btn-secondary"
                      disabled={customerModalSalesPage >= customerModalSalesTotalPages || customerModalSalesLoading}
                      onClick={() => {
                        const nextPage = Math.min(customerModalSalesTotalPages, customerModalSalesPage + 1)
                        setCustomerModalSalesPage(nextPage)
                        fetchCustomerModalSales({ customerId: customerModalCustomerId, page: nextPage })
                      }}
                    >
                      Next
                    </MotionButton>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export default Dashboard
