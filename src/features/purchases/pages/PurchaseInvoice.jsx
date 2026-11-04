import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import { Save, RotateCcw, Trash2, Edit2, X, Search, Eye, MoreVertical, Plus, FileText, Image as ImageIcon, MoreHorizontal, Download, Clock3, ArrowRight, ArrowLeft } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import EmptyDataCard from '../../../components/EmptyDataCard';
import { LoadingSkeleton, SkeletonCardList, SkeletonDetail, SkeletonOptionRows, SkeletonTable } from '../../../components/SkeletonUI'
import { getAuthToken, getAuthValue } from '../../../utils/authStorage';
import { refreshCompanySettings } from '../../../utils/api';
import MotionButton from '../../../components/MotionButton'
import ActionMenuPortal from '../../../components/ActionMenuPortal'
import CommonPDFViewer from '../../../components/CommonPDFViewer'
import { generateInvoicePdfBlob } from '../../../utils/invoicePdf'
import {
  moveInvoiceItemToMemo as moveInvoiceItemToMemoState,
  moveMemoItemToInvoice as moveMemoItemToInvoiceState
} from '../../../utils/invoiceItems'
import { getActionDropdownPosition } from '../../../utils/dropdownPosition'
import { handleApiError, showSuccessToast, showErrorToast } from '../../../utils/toast'
import { formatDateMMDDYYYY } from '../../../utils/formatters'
import { useDebouncedValue, useLatestAbortController } from '../../../utils/useApiRequest';
import { apiFetch as fetch } from '../../../utils/authStorage'
import { API_BASE_URL } from '../../../config/urls'
import { API_ENDPOINTS } from '../../../config/api-endpoints'
import { PAGINATION } from '../../../config/dimensions'
import { VALIDATION_MESSAGES } from '../../../config/validation-messages'
import { ROLES } from '../../../constants/roles'
import InvoiceMobile from '../../../../Mobile/src/pages/Sales/InvoiceMobile'

const API_URL = `${API_BASE_URL}${API_ENDPOINTS.purchaseInvoices}`;
const CUSTOMERS_API_URL = `${API_BASE_URL}${API_ENDPOINTS.customers}`;
const VENDORS_API_URL = `${API_BASE_URL}${API_ENDPOINTS.vendors}`;
const MAX_ATTACHMENT_SIZE_BYTES = 25 * 1024 * 1024;
const ATTACHMENT_ACCEPT = '.jpg,.jpeg,.png,.gif,.webp,.svg,.pdf,image/jpeg,image/png,image/gif,image/webp,image/svg+xml,application/pdf';
const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  'application/pdf'
]);
const ALLOWED_ATTACHMENT_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'pdf']);

const isAllowedAttachmentFile = (file) => {
  const fileType = String(file?.type || '').toLowerCase();
  if (ALLOWED_ATTACHMENT_MIME_TYPES.has(fileType)) return true;

  const fileName = String(file?.name || '');
  const extension = fileName.includes('.') ? fileName.split('.').pop().toLowerCase() : '';
  return ALLOWED_ATTACHMENT_EXTENSIONS.has(extension);
};

const getAttachmentMimeType = (attachment) => {
  const fileType = String(attachment?.type || '').toLowerCase();
  if (fileType) return fileType;

  const dataUrl = String(attachment?.dataUrl || '');
  const mimeMatch = dataUrl.match(/^data:([^;]+);/i);
  return String(mimeMatch?.[1] || '').toLowerCase();
};

const isImageAttachment = (attachment) => getAttachmentMimeType(attachment).startsWith('image/');

const isPdfAttachment = (attachment) => getAttachmentMimeType(attachment) === 'application/pdf';

const getAttachmentMenuItems = (attachments = []) => {
  let imageIndex = 0;
  let pdfIndex = 0;
  let attachmentIndex = 0;

  return attachments
    .filter((attachment) => attachment?.dataUrl)
    .map((attachment) => {
      if (isImageAttachment(attachment)) {
        imageIndex += 1;
        return { attachment, label: `Image ${imageIndex}` };
      }

      if (isPdfAttachment(attachment)) {
        pdfIndex += 1;
        return { attachment, label: `PDF ${pdfIndex}` };
      }

      attachmentIndex += 1;
      return { attachment, label: `Attachment ${attachmentIndex}` };
    });
};

const readJsonResponse = async (response, fallbackMessage) => {
  const raw = await response.text();
  let data;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    throw new Error(data?.message || raw || fallbackMessage || `Request failed (${response.status})`);
  }
  return data || {};
};

function PurchaseInvoice() {
  // Responsive state
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const [productOptions, setProductOptions] = useState([]);
  const [productOptionsLoading, setProductOptionsLoading] = useState(true);

  // Invoice form state
  const [invoiceForm, setInvoiceForm] = useState({
    invoiceNumber: '',
    clientId: '',
    clientType: 'Vendor',
    invoiceDate: new Date().toISOString().split('T')[0],
    transactionDescription: '',
    items: [
      { product: '', description: '', amount: 0 }
    ],
    memos: [],
    attachments: [],
    totalAmount: 0
  });

  // Validation errors state
  const [errors, setErrors] = useState({});
  const [formSubmitted, setFormSubmitted] = useState(false);
  const [attachmentError, setAttachmentError] = useState('');
  const [isAttachmentDragging, setIsAttachmentDragging] = useState(false);

  // Edit mode state
  const [editingInvoiceId, setEditingInvoiceId] = useState(null);
  const [formOpen, setFormOpen] = useState(false);

  // Invoices list state
  const [invoices, setInvoices] = useState([]);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(false);
  const [listLoading, setListLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery);
  const [sortColumn, setSortColumn] = useState('');
  const [sortOrder, setSortOrder] = useState('asc');

  const handleSort = (column) => {
    if (sortColumn === column) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortColumn(column);
      setSortOrder('asc');
    }
  };

  const isAdmin = (getAuthValue('userRole') || '').toLowerCase() === ROLES.admin;
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoInvoice, setInfoInvoice] = useState(null);
  const [infoLoading, setInfoLoading] = useState(false);
  const [infoNowMs, setInfoNowMs] = useState(0);
  const [invoiceHistoryOpen, setInvoiceHistoryOpen] = useState(false);
  const [invoiceHistory, setInvoiceHistory] = useState(null);
  const [invoiceHistoryLoading, setInvoiceHistoryLoading] = useState(false);
  const [invoiceHistoryPage, setInvoiceHistoryPage] = useState(1);
  const [openDropdownId, setOpenDropdownId] = useState(null);
  const [dropdownInvoice, setDropdownInvoice] = useState(null);
  const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0 });
  const [dropdownUp, setDropdownUp] = useState(false);
  const [attachmentsMenuOpen, setAttachmentsMenuOpen] = useState(false);
  const dropdownRef = useRef(null);
  const dropdownAnchorRectRef = useRef(null);
  const attachmentInputRef = useRef(null);
  const [pdfViewerOpen, setPdfViewerOpen] = useState(false);
  const [pdfBlobUrl, setPdfBlobUrl] = useState(null);
  const [pdfFileName, setPdfFileName] = useState('purchase_invoice.pdf');
  const [pdfViewerLoading, setPdfViewerLoading] = useState(false);
  const [pdfViewerError, setPdfViewerError] = useState('');
  const [attachmentViewerOpen, setAttachmentViewerOpen] = useState(false);
  const [selectedAttachment, setSelectedAttachment] = useState(null);
  const [companySettings, setCompanySettings] = useState({
    companyName: '',
    companyAddress: '',
    companyEmail: '',
    companyContactNumber: '',
    bankDetails: {
      bankName: '',
      bankAddress: '',
      accountNumber: '',
      ifscCode: ''
    }
  });

  // Fetch company settings
  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}${API_ENDPOINTS.companySettings}`);
        if (res.ok) {
          const data = await res.json();
          setCompanySettings(data.settings);
        }
      } catch (err) {
        console.error('Error fetching company settings:', err);
      }
    };
    fetchSettings();
  }, []);

  useEffect(() => {
    const fetchActiveProducts = async () => {
      setProductOptionsLoading(true);
      try {
        const token = getAuthToken();
        const response = await fetch(`${API_BASE_URL}${API_ENDPOINTS.products}?activeOnly=true&limit=1000`, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined
        });
        const data = await readJsonResponse(response, 'Error fetching products');
        setProductOptions((data.products || []).map((product) => product.productName).filter(Boolean));
      } catch (err) {
        handleApiError(err, 'Error fetching products');
        setProductOptions([]);
      } finally {
        setProductOptionsLoading(false);
      }
    };

    fetchActiveProducts();
  }, []);
  const overlayMotion = {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 }
  };
  const modalMotion = {
    initial: { opacity: 0, y: 24, scale: 0.98 },
    animate: { opacity: 1, y: 0, scale: 1 },
    exit: { opacity: 0, y: 16, scale: 0.98 }
  };

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (openDropdownId && dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setOpenDropdownId(null);
        setDropdownInvoice(null);
        setAttachmentsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [openDropdownId]);

  useEffect(() => {
    if (!openDropdownId) return undefined;

    const closeOnScroll = () => {
      setOpenDropdownId(null);
      setDropdownInvoice(null);
      setAttachmentsMenuOpen(false);
    };

    document.addEventListener('scroll', closeOnScroll, true);
    window.addEventListener('scroll', closeOnScroll, true);
    window.addEventListener('wheel', closeOnScroll, { passive: true });
    window.addEventListener('touchmove', closeOnScroll, { passive: true });
    return () => {
      document.removeEventListener('scroll', closeOnScroll, true);
      window.removeEventListener('scroll', closeOnScroll, true);
      window.removeEventListener('wheel', closeOnScroll);
      window.removeEventListener('touchmove', closeOnScroll);
    };
  }, [openDropdownId]);

  useLayoutEffect(() => {
    if (!openDropdownId || !dropdownRef.current || !dropdownAnchorRectRef.current) return;

    const { top, left, shouldOpenUp } = getActionDropdownPosition({
      rect: dropdownAnchorRectRef.current,
      dropdownWidth: dropdownRef.current.offsetWidth,
      dropdownHeight: dropdownRef.current.offsetHeight
    });
    setDropdownPosition((current) => current.top === top && current.left === left ? current : { top, left });
    setDropdownUp(shouldOpenUp);
  }, [openDropdownId, attachmentsMenuOpen, dropdownInvoice?.attachments?.length, isAdmin]);

  const formatTimeAgo = (dateValue) => {
    const d = dateValue ? new Date(dateValue) : null
    if (!d || Number.isNaN(d.getTime())) return ''
    if (!infoNowMs) return ''
    const diffMs = infoNowMs - d.getTime()
    const diffSec = Math.floor(diffMs / 1000)
    if (diffSec < 10) return 'just now'
    if (diffSec < 60) return `${diffSec} seconds ago`
    const diffMin = Math.floor(diffSec / 60)
    if (diffMin < 60) return `${diffMin} minutes ago`
    const diffHr = Math.floor(diffMin / 60)
    if (diffHr < 24) return `${diffHr} hours ago`
    const diffDay = Math.floor(diffHr / 24)
    return `${diffDay} days ago`
  }

  const truncateText = (value, max = 15) => {
    const s = String(value ?? '')
    if (s.length <= max) return s
    return s.slice(0, max) + '...'
  }

  const truncateTextByChars = (value, maxChars = 30) => {
    const s = String(value ?? '').trim()
    if (!s) return ''
    if (s.length <= maxChars) return s
    return `${s.slice(0, maxChars)}...`
  }

  const getClientDisplayLabel = (client) => {
    const baseName =
      client?.customerName ||
      client?.vendorName ||
      `${client?.firstName || ''} ${client?.lastName || ''}`.replace(/\s+/g, ' ').trim() ||
      'Unknown'
    const withCompany = client?.companyName ? `${baseName} - ${client.companyName}` : baseName
    return client?.id ? `${withCompany}` : withCompany
  }

  const getInvoiceItemDescription = (invoice) => {
    const mainItems = Array.isArray(invoice?.items) ? invoice.items : []
    const descriptions = (mainItems.length > 0
      ? mainItems
      : (Array.isArray(invoice?.memos) ? invoice.memos : [])
        .flatMap((memo) => Array.isArray(memo?.memoItems) ? memo.memoItems : [])
    )
      .map((item) => String(item?.description || '').trim())
      .filter(Boolean)

    const separator = mainItems.length > 0 ? '\n' : ', '
    return descriptions.map((description, index) => `${index + 1}. ${description}`).join(separator)
  }

  const getInvoiceListDescription = (invoice) => {
    const rawInvoiceDescription = String(invoice?.transactionDescription || '').trim()
    const rawItemDescription = getInvoiceItemDescription(invoice)
    if (!rawInvoiceDescription && !rawItemDescription) return ''

    const invoiceDescription = rawInvoiceDescription || '-'
    const itemDescription = rawItemDescription.replace(/\n/g, ' ') || '-'
    return `${invoiceDescription}\n${itemDescription}`
  }

  const formatDateDDMMMYYYY = (dateValue) => {
    return formatDateMMDDYYYY(dateValue)
  }

  const formatFileSize = (sizeBytes) => {
    const size = Number(sizeBytes || 0)
    if (!size || Number.isNaN(size)) return '-'
    if (size < 1024) return `${size} B`
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(2)} KB`
    return `${(size / (1024 * 1024)).toFixed(2)} MB`
  }

  // Vendor dropdown autocomplete state
  const [vendorSearchText, setVendorSearchText] = useState('');
  const [isVendorDropdownOpen, setIsVendorDropdownOpen] = useState(false);
  const [vendorOptionsLoading, setVendorOptionsLoading] = useState(true);
  const [openProductDropdownIndex, setOpenProductDropdownIndex] = useState(null);

  // Only vendors for purchase invoices
  const allVendors = useMemo(() => [
    ...vendors.map(v => ({ ...v, type: 'Vendor', name: v.vendorName }))
  ], [vendors]);

  const filteredVendors = useMemo(() => allVendors.filter(v =>
    v.name?.toLowerCase().includes(vendorSearchText.toLowerCase()) ||
    v.companyName?.toLowerCase().includes(vendorSearchText.toLowerCase()) ||
    v.id?.toLowerCase().includes(vendorSearchText.toLowerCase())
  ), [allVendors, vendorSearchText]);

  // Fetch next invoice number
  const fetchNextInvoiceNumber = async () => {
    try {
      const response = await fetch(`${API_URL}/next-number`);
      const data = await readJsonResponse(response, 'Error fetching next invoice number');
      setInvoiceForm(prev => ({ ...prev, invoiceNumber: data.nextNumber }));
    } catch (err) {
      handleApiError(err, 'Error fetching next invoice number');
    }
  };

  // Fetch vendors for dropdown
  const fetchVendorsList = async () => {
    setVendorOptionsLoading(true);
    try {
      const response = await fetch(`${VENDORS_API_URL}?limit=1000`); // Get all for dropdown
      const data = await readJsonResponse(response, 'Error fetching vendors');
      setVendors(data.vendors || []);
    } catch (err) {
      handleApiError(err, 'Error fetching vendors');
    } finally {
      setVendorOptionsLoading(false);
    }
  };

  // Fetch customers for dropdown
  const fetchCustomersList = async () => {
    try {
      const response = await fetch(`${CUSTOMERS_API_URL}?limit=1000`); // Get all for dropdown
      const data = await readJsonResponse(response, 'Error fetching customers');
      setCustomers(data.customers || []);
    } catch (err) {
      handleApiError(err, 'Error fetching customers');
    }
  };

  const invoiceListRequestSequence = useRef(0);
  const startInvoiceListRequest = useLatestAbortController();

  // Fetch invoices on component mount
  const fetchInvoices = async (page = 1, search = searchQuery, column = sortColumn, order = sortOrder) => {
    if (search !== debouncedSearchQuery) return;
    const requestSequence = ++invoiceListRequestSequence.current;
    const request = startInvoiceListRequest();
    setListLoading(true);
    try {
      let url = `${API_URL}?page=${page}&limit=${PAGINATION.defaultPageSize}&search=${encodeURIComponent(search)}`;
      if (column) {
        url += `&sortColumn=${encodeURIComponent(column)}&sortOrder=${encodeURIComponent(order)}`;
      }
      const response = await fetch(url, { signal: request.signal });
      const data = await readJsonResponse(response, 'Error fetching invoices');
      if (request.signal.aborted || requestSequence !== invoiceListRequestSequence.current) return;
      setInvoices(data.invoices || []);
      setTotalPages(data.totalPages || 0);
      setCurrentPage(page);
    } catch (err) {
      if (!request.signal.aborted && requestSequence === invoiceListRequestSequence.current) {
        handleApiError(err, 'Error fetching invoices');
      }
    } finally {
      if (!request.signal.aborted && requestSequence === invoiceListRequestSequence.current) setListLoading(false);
    }
  };

  useEffect(() => {
    if (searchQuery !== debouncedSearchQuery) return;
    // Reset to page 1 when search query or sort changes
    fetchInvoices(1, debouncedSearchQuery, sortColumn, sortOrder);
  }, [searchQuery, debouncedSearchQuery, sortColumn, sortOrder]);

  useEffect(() => {
    fetchCustomersList();
    fetchVendorsList();
    fetchNextInvoiceNumber();
  }, []);

  // Calculate total amount whenever items change
  useEffect(() => {
    const total = (Array.isArray(invoiceForm.items) ? invoiceForm.items : []).reduce((sum, item) => {
      const amount = parseFloat(item.amount) || 0;
      return sum + amount;
    }, 0);

    setInvoiceForm(prev => ({ ...prev, totalAmount: total }));
  }, [invoiceForm.items]);

  // Validation function
  const validateForm = () => {
    const newErrors = {};

    if (!invoiceForm.clientId) {
      newErrors.clientId = VALIDATION_MESSAGES.selectClient;
    }

    if (!invoiceForm.invoiceDate) {
      newErrors.invoiceDate = 'Invoice date is required';
    }

    const hasMemoItems = (Array.isArray(invoiceForm.memos) ? invoiceForm.memos : []).some((memo) =>
      (Array.isArray(memo?.memoItems) ? memo.memoItems : []).some((item) => (
        String(item?.product || '').trim()
        || String(item?.description || '').trim()
        || Number(item?.amount) !== 0
        || item?.quantity !== undefined
        || item?.rate !== undefined
      ))
    );

    if (invoiceForm.items.length === 0 && !hasMemoItems) {
      newErrors.items = 'At least one item is required';
    }

    const itemErrors = [];
    let hasItemErrors = false;

    invoiceForm.items.forEach((item, index) => {
      const isBlankRow = !String(item.product || '').trim()
        && !String(item.description || '').trim()
        && (item.amount === '' || Number(item.amount) === 0)
        && item.quantity === undefined
        && item.rate === undefined;
      if (isBlankRow && hasMemoItems) return;

      const itemError = {};
      const trimmedProduct = typeof item.product === 'string' ? item.product.trim() : '';
      if (!trimmedProduct) {
        itemError.product = 'Product name is required';
        hasItemErrors = true;
      }
      const parsedAmount = item.amount === '' || item.amount === null || item.amount === undefined ? NaN : Number(item.amount);
      if (Number.isNaN(parsedAmount)) {
        itemError.amount = 'Valid amount is required';
        hasItemErrors = true;
      }
      itemErrors[index] = itemError;
    });

    if (hasItemErrors) {
      newErrors.itemErrors = itemErrors;
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  // Form handlers
  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setInvoiceForm(prev => ({
      ...prev,
      [name]: value
    }));

    if (formSubmitted && errors[name]) {
      setErrors(prev => {
        const newErrors = { ...prev };
        delete newErrors[name];
        return newErrors;
      });
    }
  };

  const handleItemChange = (index, field, value) => {
    const newItems = [...invoiceForm.items];
    newItems[index] = { ...newItems[index], [field]: value };

    setInvoiceForm(prev => ({
      ...prev,
      items: newItems
    }));
  };

  const addItemRow = () => {
    setInvoiceForm(prev => ({
      ...prev,
      items: [...prev.items, { product: '', description: '', amount: 0 }]
    }));
  };

  const createMemoEntry = () => ({
    id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `memo-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    title: '',
    description: '',
    memoItems: [{ product: '', description: '', amount: 0 }]
  });

  const addMemoRow = () => {
    setInvoiceForm(prev => {
      const memos = Array.isArray(prev.memos) ? prev.memos : [];
      if (memos.length > 0) return prev;
      return { ...prev, memos: [createMemoEntry()] };
    });
  };

  const handleMemoItemChange = (memoIndex, itemIndex, field, value) => {
    setInvoiceForm(prev => ({
      ...prev,
      memos: (Array.isArray(prev.memos) ? prev.memos : []).map((memo, index) => {
        if (index !== memoIndex) return memo;
        return {
          ...memo,
          memoItems: (Array.isArray(memo.memoItems) ? memo.memoItems : []).map((item, itemRowIndex) =>
            itemRowIndex === itemIndex ? { ...item, [field]: value } : item
          )
        };
      })
    }));
  };

  const addMemoItemRow = (memoIndex) => {
    setInvoiceForm(prev => ({
      ...prev,
      memos: (Array.isArray(prev.memos) ? prev.memos : []).map((memo, index) => {
        if (index !== memoIndex) return memo;
        return {
          ...memo,
          memoItems: [...(Array.isArray(memo.memoItems) ? memo.memoItems : []), { product: '', description: '', amount: 0 }]
        };
      })
    }));
  };

  const removeMemoItemRow = (memoIndex, itemIndex) => {
    setInvoiceForm(prev => ({
      ...prev,
      memos: (Array.isArray(prev.memos) ? prev.memos : []).map((memo, index) => {
        if (index !== memoIndex) return memo;
        const items = Array.isArray(memo.memoItems) ? memo.memoItems : [];
        const filtered = items.filter((_, rowIndex) => rowIndex !== itemIndex);
        return {
          ...memo,
          memoItems: filtered.length > 0 ? filtered : [{ product: '', description: '', amount: 0 }]
        };
      })
    }));
  };

  const removeMemoRow = (index) => {
    setInvoiceForm(prev => ({
      ...prev,
      memos: (Array.isArray(prev.memos) ? prev.memos : []).filter((_, memoIndex) => memoIndex !== index)
    }));
  };

  const moveMemoItemToInvoice = (memoIndex, itemIndex) => {
    setInvoiceForm(prev => ({
      ...prev,
      ...moveMemoItemToInvoiceState(prev.items, prev.memos, memoIndex, itemIndex)
    }));
  };

  const moveInvoiceItemToMemo = (itemIndex) => {
    setInvoiceForm(prev => ({
      ...prev,
      ...moveInvoiceItemToMemoState(prev.items, prev.memos, itemIndex)
    }));
  };

  const removeItemRow = (index) => {
    if (invoiceForm.items.length > 1) {
      const newItems = invoiceForm.items.filter((_, i) => i !== index);
      setInvoiceForm(prev => ({
        ...prev,
        items: newItems
      }));
    }
  };

  const handleAttachmentChange = async (event) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    const currentAttachments = Array.isArray(invoiceForm.attachments) ? invoiceForm.attachments : [];
    const remainingSlots = Math.max(0, 2 - currentAttachments.length);

    if (remainingSlots === 0) {
      setAttachmentError('You can upload up to 2 files only.');
      event.target.value = '';
      return;
    }

    const supportedFiles = files.filter(isAllowedAttachmentFile);
    const sizeAllowedFiles = supportedFiles.filter((file) => Number(file?.size || 0) <= MAX_ATTACHMENT_SIZE_BYTES);
    const selectedFiles = sizeAllowedFiles.slice(0, remainingSlots);
    const hasUnsupportedFiles = supportedFiles.length !== files.length;
    const hasOversizedFiles = sizeAllowedFiles.length !== supportedFiles.length;

    if (selectedFiles.length === 0) {
      const blockingMessages = [];
      if (hasUnsupportedFiles) {
        blockingMessages.push('Only JPEG, JPG, PNG, GIF, WebP, SVG, and PDF files are supported.');
      }
      if (hasOversizedFiles) {
        blockingMessages.push('Each uploaded file must be 25 MB or smaller.');
      }
      setAttachmentError(blockingMessages.join(' ') || 'No valid files were selected.');
      event.target.value = '';
      return;
    }

    const errorMessages = [];
    if (hasUnsupportedFiles) {
      errorMessages.push('Only JPEG, JPG, PNG, GIF, WebP, SVG, and PDF files are supported.');
    }
    if (hasOversizedFiles) {
      errorMessages.push('Each uploaded file must be 25 MB or smaller.');
    }
    if (sizeAllowedFiles.length > remainingSlots) {
      errorMessages.push('Only 2 files are allowed. Extra files were ignored.');
    }
    setAttachmentError(errorMessages.join(' '));

    const toDataUrl = (file) => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ name: file.name, type: file.type, size: file.size, dataUrl: String(reader.result || '') });
      reader.onerror = () => reject(new Error(`Unable to read file ${file.name}`));
      reader.readAsDataURL(file);
    });

    try {
      const attachments = await Promise.all(selectedFiles.map(toDataUrl));
      setInvoiceForm(prev => ({
        ...prev,
        attachments: [...(Array.isArray(prev.attachments) ? prev.attachments : []), ...attachments]
      }));
    } catch (err) {
      console.error('Error reading attachment files:', err);
      setAttachmentError('Could not read one or more photos.');
    } finally {
      event.target.value = '';
    }
  };

  const handleAttachmentDrop = async (event) => {
    event.preventDefault();
    setIsAttachmentDragging(false);
    const files = Array.from(event.dataTransfer?.files || []);
    if (files.length === 0) return;

    const currentAttachments = Array.isArray(invoiceForm.attachments) ? invoiceForm.attachments : [];
    const remainingSlots = Math.max(0, 2 - currentAttachments.length);

    if (remainingSlots === 0) {
      setAttachmentError('You can upload up to 2 files only.');
      return;
    }

    const supportedFiles = files.filter(isAllowedAttachmentFile);
    const sizeAllowedFiles = supportedFiles.filter((file) => Number(file?.size || 0) <= MAX_ATTACHMENT_SIZE_BYTES);
    const selectedFiles = sizeAllowedFiles.slice(0, remainingSlots);
    const hasUnsupportedFiles = supportedFiles.length !== files.length;
    const hasOversizedFiles = sizeAllowedFiles.length !== supportedFiles.length;

    if (selectedFiles.length === 0) {
      const blockingMessages = [];
      if (hasUnsupportedFiles) {
        blockingMessages.push('Only JPEG, JPG, PNG, GIF, WebP, SVG, and PDF files are supported.');
      }
      if (hasOversizedFiles) {
        blockingMessages.push('Each uploaded file must be 25 MB or smaller.');
      }
      setAttachmentError(blockingMessages.join(' ') || 'No valid files were selected.');
      return;
    }

    const errorMessages = [];
    if (hasUnsupportedFiles) {
      errorMessages.push('Only JPEG, JPG, PNG, GIF, WebP, SVG, and PDF files are supported.');
    }
    if (hasOversizedFiles) {
      errorMessages.push('Each uploaded file must be 25 MB or smaller.');
    }
    if (sizeAllowedFiles.length > remainingSlots) {
      errorMessages.push('Only 2 files are allowed. Extra files were ignored.');
    }
    setAttachmentError(errorMessages.join(' '));

    const toDataUrl = (file) => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ name: file.name, type: file.type, size: file.size, dataUrl: String(reader.result || '') });
      reader.onerror = () => reject(new Error(`Unable to read file ${file.name}`));
      reader.readAsDataURL(file);
    });

    try {
      const attachments = await Promise.all(selectedFiles.map(toDataUrl));
      setInvoiceForm(prev => ({
        ...prev,
        attachments: [...(Array.isArray(prev.attachments) ? prev.attachments : []), ...attachments]
      }));
    } catch (err) {
      console.error('Error reading attachment files:', err);
      setAttachmentError('Could not read one or more photos.');
    }
  };

  const handleAttachmentDragOver = (event) => {
    event.preventDefault();
    if (!loading) setIsAttachmentDragging(true);
  };

  const handleAttachmentDragLeave = (event) => {
    event.preventDefault();
    setIsAttachmentDragging(false);
  };

  const removeAttachment = (index) => {
    setInvoiceForm(prev => ({
      ...prev,
      attachments: (Array.isArray(prev.attachments) ? prev.attachments : []).filter((_, i) => i !== index)
    }));
    setAttachmentError('');
  };

  const handleInvoiceSubmit = async (e) => {
    e.preventDefault();
    setFormSubmitted(true);

    if (!validateForm()) {
      return;
    }

    setLoading(true);
    try {
      const token = getAuthToken();
      if (editingInvoiceId) {
        // Update existing invoice
        const response = await fetch(`${API_URL}/${editingInvoiceId}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify(invoiceForm)
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => null);
          throw new Error(errorData?.message || 'Error updating invoice');
        }

        setEditingInvoiceId(null);
        showSuccessToast('Invoice updated successfully!');
      } else {
        // Add new invoice
        const response = await fetch(API_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify(invoiceForm)
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => null);
          throw new Error(errorData?.message || 'Error saving invoice');
        }

        showSuccessToast('Invoice created successfully!');
      }

      // Reset form immediately after success
      setInvoiceForm({
        invoiceNumber: '',
        clientId: '',
        clientType: 'Vendor',
        invoiceDate: new Date().toISOString().split('T')[0],
        transactionDescription: '',
        items: [{ product: '', description: '', amount: 0 }],
        memos: [],
        attachments: [],
        totalAmount: 0
      });
      setVendorSearchText('');
      setAttachmentError('');
      setErrors({});
      setFormSubmitted(false);
      setFormOpen(false);

      // Fetch latest data in background, don't fail if this errors
      try {
        await fetchInvoices(1);
        await fetchNextInvoiceNumber();
      } catch (fetchErr) {
        // Silent fail for background refresh - user has already seen success message
        console.error('Error refreshing invoice list:', fetchErr);
      }
    } catch (err) {
      handleApiError(err, 'Error saving invoice');
    } finally {
      setLoading(false);
    }
  };

  const openInfo = async (invoice) => {
    setInfoOpen(true);
    setInfoInvoice(invoice || null);
    const id = invoice?._id;
    if (!id) return;
    setInfoLoading(true);
    setInfoNowMs(Date.now());
    try {
      const token = getAuthToken();
      const response = await fetch(`${API_URL}/detail/${id}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined
      });
      const data = await readJsonResponse(response, 'Error fetching invoice info');
      setInfoInvoice(data || null);
    } catch (err) {
      handleApiError(err, 'Error fetching invoice info');
    } finally {
      setInfoLoading(false);
    }
  };

  const refreshInfo = async () => {
    const id = infoInvoice?._id;
    if (!id) return;
    setInfoLoading(true);
    setInfoNowMs(Date.now());
    try {
      const token = getAuthToken();
      const response = await fetch(`${API_URL}/detail/${id}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined
      });
      const data = await readJsonResponse(response, 'Error refreshing invoice info');
      setInfoInvoice(data || null);
    } catch (err) {
      handleApiError(err, 'Error refreshing invoice info');
    } finally {
      setInfoLoading(false);
    }
  };

  const closeInfo = () => {
    setInfoOpen(false);
    setInfoInvoice(null);
  };

  const openInvoiceHistory = async (invoice) => {
    if (!isAdmin || !invoice?._id) return;
    setInvoiceHistoryPage(1);
    setInvoiceHistoryOpen(true);
    setInvoiceHistoryLoading(true);
    setInvoiceHistory(null);
    try {
      const token = getAuthToken();
      const response = await fetch(`${API_URL}/${invoice._id}/history`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.message || 'Failed to load invoice history');
      setInvoiceHistory(data);
    } catch (error) {
      showErrorToast(error?.message || 'Failed to load invoice history');
      setInvoiceHistoryOpen(false);
    } finally {
      setInvoiceHistoryLoading(false);
    }
  };

  const handleEditInvoice = (invoice) => {
    const clientType = invoice.clientType || 'Vendor';
    const clientId = invoice.clientId || invoice.vendorId?._id || invoice.vendorId;
    const client = invoice.vendorId;
    const clientName = client?.customerName || client?.vendorName || '';
    const companyName = client?.companyName || '';
    const clientIdStr = client?.id || '';

    setInvoiceForm({
      invoiceNumber: invoice.invoiceNumber,
      clientId: clientId,
      clientType: clientType,
      invoiceDate: new Date(invoice.invoiceDate).toISOString().split('T')[0],
      transactionDescription: invoice.transactionDescription || '',
      items: invoice.items.map(item => ({ ...item })),
      memos: Array.isArray(invoice.memos) ? invoice.memos.map(memo => ({
        ...memo,
        id: memo?.id || `memo-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        title: memo?.title || '',
        description: memo?.description || '',
        memoItems: Array.isArray(memo?.memoItems) ? memo.memoItems.map(item => ({ ...item })) : [],
        createdAt: memo?.createdAt || new Date().toISOString()
      })) : [],
      attachments: Array.isArray(invoice.attachments) ? invoice.attachments : [],
      totalAmount: invoice.totalAmount
    });
    setVendorSearchText(clientName ? `${clientName}${companyName ? ' - ' + companyName : ''}` : '');
    setEditingInvoiceId(invoice._id);
    setErrors({});
    setFormSubmitted(false);
    setFormOpen(true);
  };

  const handleCancelEdit = async () => {
    setEditingInvoiceId(null);
    setInvoiceForm({
      invoiceNumber: '',
      clientId: '',
      clientType: 'Vendor',
      invoiceDate: new Date().toISOString().split('T')[0],
      transactionDescription: '',
      items: [{ product: '', description: '', amount: 0 }],
      memos: [],
      attachments: [],
      totalAmount: 0
    });
    setVendorSearchText('');
    setAttachmentError('');
    await fetchNextInvoiceNumber();
    setErrors({});
    setFormSubmitted(false);
    setFormOpen(false);
  };

  const openCreateInvoice = async () => {
    if (loading) return;
    setEditingInvoiceId(null);
    setInvoiceForm({
      invoiceNumber: '',
      clientId: '',
      clientType: 'Vendor',
      invoiceDate: new Date().toISOString().split('T')[0],
      transactionDescription: '',
      items: [{ product: '', description: '', amount: 0 }],
      memos: [],
      attachments: [],
      totalAmount: 0
    });
    setVendorSearchText('');
    setIsVendorDropdownOpen(false);
    setAttachmentError('');
    await fetchNextInvoiceNumber();
    setErrors({});
    setFormSubmitted(false);
    setFormOpen(true);
  };

  const closeInvoiceForm = () => {
    if (loading) return;
    setFormOpen(false);
  };

  const generatePurchaseInvoicePDF = async (invoice) => {
    setPdfViewerOpen(true);
    setPdfViewerLoading(true);
    setPdfViewerError('');
    setPdfBlobUrl(null);

    try {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const pdfCompanySettings = await refreshCompanySettings(API_BASE_URL, companySettings);
      setCompanySettings(pdfCompanySettings);
      const generatedPdf = await generateInvoicePdfBlob({ invoiceType: 'purchase', invoice, companySettings: pdfCompanySettings });
      const url = URL.createObjectURL(generatedPdf.blob);
      setPdfBlobUrl(url);
      setPdfFileName(generatedPdf.fileName);
    } catch (error) {
      console.error('Error generating purchase invoice PDF:', error);
      setPdfViewerError('Unable to generate this purchase invoice PDF.');
    } finally {
      setPdfViewerLoading(false);
    }
  };

  const closeActionDropdown = () => {
    setOpenDropdownId(null);
    setDropdownInvoice(null);
    setAttachmentsMenuOpen(false);
  };

  const openAttachmentPreview = (attachment) => {
    setSelectedAttachment(attachment);
    setAttachmentViewerOpen(true);
    closeActionDropdown();
  };

  const closeAttachmentPreview = () => {
    setAttachmentViewerOpen(false);
    setSelectedAttachment(null);
  };

  const openAttachmentPicker = () => {
    if (loading || (invoiceForm.attachments?.length || 0) >= 5) return;
    attachmentInputRef.current?.click();
  };

  const toggleInvoiceSelection = (id) => {
    setSelectedInvoiceIds(prev => {
      if (prev.includes(id)) {
        return prev.filter((selectedId) => selectedId !== id);
      }
      return [...prev, id];
    });
  };

  const toggleSelectAllVisibleInvoices = () => {
    const visibleIds = invoices.map((invoice) => invoice._id);
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedInvoiceIds.includes(id));
    if (allVisibleSelected) {
      setSelectedInvoiceIds(prev => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedInvoiceIds(prev => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleBulkDeleteInvoices = async () => {
    if (selectedInvoiceIds.length === 0) return;
    if (!window.confirm(`Delete ${selectedInvoiceIds.length} selected invoice(s)?`)) return;

    try {
      const token = getAuthToken();
      const response = await fetch(`${API_URL}/bulk-delete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ ids: selectedInvoiceIds })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        throw new Error(errorData?.message || 'Error deleting selected invoices');
      }

      setSelectedInvoiceIds([]);
      await fetchInvoices(1, searchQuery, sortColumn, sortOrder);
      showSuccessToast(`Deleted ${selectedInvoiceIds.length} invoice(s) successfully.`);
    } catch (err) {
      handleApiError(err, 'Error deleting selected invoices');
    }
  };

  const handleDeleteInvoice = async (id) => {
    if (window.confirm('Are you sure you want to delete this invoice?')) {
      try {
        const token = getAuthToken();
        const response = await fetch(`${API_URL}/${id}`, {
          method: 'DELETE',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined
        });
        if (!response.ok) {
          const errorData = await response.json().catch(() => null);
          throw new Error(errorData?.message || 'Error deleting invoice');
        }
        setSelectedInvoiceIds(prev => prev.filter((selectedId) => selectedId !== id));
        await fetchInvoices(currentPage, searchQuery, sortColumn, sortOrder);
        showSuccessToast('Invoice deleted successfully!');
      } catch (err) {
        handleApiError(err, 'Error deleting invoice');
      }
    }
  };

  const historyRows = (invoiceHistory?.activity || []).flatMap((event) => (event.changes || []).map((change) => ({ ...change, userName: event.userName, at: event.at })));
  const historyPageSize = 20;
  const historyTotalPages = Math.max(1, Math.ceil(historyRows.length / historyPageSize));
  const currentHistoryPage = Math.min(invoiceHistoryPage, historyTotalPages);
  const paginatedHistoryRows = historyRows.slice((currentHistoryPage - 1) * historyPageSize, currentHistoryPage * historyPageSize);

  return (
    <div className="dashboard-content invoice-page-content purchase-invoice-page-content" style={{ padding: '1rem' }}>
      <div className="invoice-desktop-actions" style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 0 }}>
        <MotionButton
          type="button"
          onClick={openCreateInvoice}
          disabled={loading}
          style={{
            padding: '0.5rem 1rem',
            background: 'var(--primary)',
            color: 'white',
            border: 'none',
            borderRadius: '8px',
            fontSize: '0.9375rem',
            fontWeight: 700,
            cursor: loading ? 'not-allowed' : 'pointer',
            transition: 'all 0.2s',
            opacity: loading ? 0.7 : 1
          }}
        >
          Add Invoice
        </MotionButton>
      </div>

      {isMobile && (
        <InvoiceMobile
          invoices={invoices}
          loading={listLoading}
          loadingDisabled={loading}
          currentPage={currentPage}
          totalPages={totalPages}
          isAdmin={isAdmin}
          showCsvUpload={false}
          onAddInvoice={openCreateInvoice}
          onActions={(invoice, event) => {
            event.stopPropagation()
            if (openDropdownId === invoice._id) {
              closeActionDropdown()
              return
            }
            const rect = event.currentTarget.getBoundingClientRect()
            dropdownAnchorRectRef.current = rect
            const { top, left, shouldOpenUp } = getActionDropdownPosition({
              rect,
              dropdownWidth: 260,
              dropdownHeight: 320
            })
            setDropdownPosition({ top, left })
            setDropdownUp(shouldOpenUp)
            setDropdownInvoice(invoice)
            setOpenDropdownId(invoice._id)
            setAttachmentsMenuOpen(false)
          }}
          onPageChange={(page) => fetchInvoices(page, searchQuery)}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          getClientDisplayLabel={getClientDisplayLabel}
          getInvoiceListDescription={getInvoiceListDescription}
          formatDate={formatDateDDMMMYYYY}
          title="Purchase Invoice"
          clientLabel="Vendor Name"
          searchPlaceholder="Search invoice fields or keywords..."
        />
      )}

      <AnimatePresence>
        {formOpen && (
          <ActionMenuPortal>
            <motion.div
              style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(0,0,0,0.55)',
                zIndex: 9999,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '1rem'
              }}
              initial={overlayMotion.initial}
              animate={overlayMotion.animate}
              exit={overlayMotion.exit}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) closeInvoiceForm()
              }}
            >
              <motion.div
                className="card"
                style={{
                  width: 'min(1100px, 96vw)',
                  maxHeight: '88vh',
                  overflow: 'auto',
                  padding: '1.5rem'
                }}
                initial={modalMotion.initial}
                animate={modalMotion.animate}
                exit={modalMotion.exit}
                transition={{ duration: 0.24, ease: 'easeOut' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <h2 style={{ margin: 0, color: 'var(--text-header)', fontSize: '1.25rem' }}>
                    {editingInvoiceId ? 'Edit Invoice' : 'New Invoice'}
                  </h2>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginLeft: 'auto' }}>
                    <div
                      style={{
                        padding: '0.4rem 0.75rem',
                        border: '1px solid var(--border)',
                        borderRadius: 999,
                        background: 'var(--bg-main)',
                        color: 'var(--text-muted)',
                        fontSize: '0.875rem',
                        fontWeight: 800,
                        whiteSpace: 'nowrap'
                      }}
                    >
                      Invoice No : {invoiceForm.invoiceNumber || 'xxxx'}
                    </div>
                    <MotionButton
                      type="button"
                      onClick={closeInvoiceForm}
                      disabled={loading}
                      className="btn btn-secondary"
                      style={{
                        padding: '0.5rem 1rem',
                        // background: 'var(--bg-main)',
                        color: 'var(--text-header)',
                        // border: '1px solid var(--border)',
                        borderRadius: '8px',
                        fontSize: '0.9375rem',
                        fontWeight: 600,
                        cursor: loading ? 'not-allowed' : 'pointer',
                        transition: 'all 0.2s',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        opacity: loading ? 0.7 : 1
                      }}
                    >
                      <X size={16} />
                      {/* Close */}
                    </MotionButton>
                  </div>
                </div>

                <form onSubmit={handleInvoiceSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 280px', position: 'relative' }}>
                      <label style={{ display: 'block', marginBottom: '0.25rem', fontWeight: 700, color: 'var(--text-header)', fontSize: '0.875rem' }}>
                        Select Company <span style={{ color: 'var(--danger)' }}>*</span>
                      </label>
                      <div style={{ position: 'relative' }}>
                        <input
                          type="text"
                          placeholder="Search Company..."
                          value={vendorSearchText}
                          onChange={(e) => {
                            setVendorSearchText(e.target.value);
                            setIsVendorDropdownOpen(e.target.value.length > 0);
                            if (invoiceForm.clientId) {
                              setInvoiceForm(prev => ({ ...prev, clientId: '', clientType: 'Vendor' }));
                            }
                            if (formSubmitted && errors.clientId) {
                              setErrors(prev => {
                                const newE = { ...prev };
                                delete newE.clientId;
                                return newE;
                              });
                            }
                          }}
                          onFocus={(e) => {
                            if (e.target.value.length > 0) setIsVendorDropdownOpen(true);
                          }}
                          onBlur={() => setTimeout(() => setIsVendorDropdownOpen(false), 200)}
                          disabled={loading}
                          style={{
                            width: '100%',
                            padding: '0.5rem 0.75rem',
                            border: `1px solid ${errors.clientId ? 'var(--danger)' : 'var(--border)'}`,
                            borderRadius: '6px',
                            fontSize: '0.875rem',
                            background: 'var(--bg-card)',
                            color: 'var(--text-header)',
                            outline: 'none'
                          }}
                        />
                        {isVendorDropdownOpen && (
                          <ul style={{
                            position: 'absolute',
                            top: '100%',
                            left: 0,
                            right: 0,
                            maxHeight: '250px',
                            overflowY: 'auto',
                            background: 'var(--bg-card)',
                            border: '1px solid var(--border)',
                            borderRadius: '6px',
                            marginTop: '4px',
                            padding: 0,
                            listStyle: 'none',
                            zIndex: 10,
                            boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)'
                          }}>
                            {vendorOptionsLoading ? <SkeletonOptionRows rows={3} /> : filteredVendors.length ? filteredVendors.map(vendor => (
                              <li
                                key={vendor._id + vendor.type}
                                onClick={() => {
                                  setInvoiceForm(prev => ({ ...prev, clientId: vendor._id, clientType: vendor.type }));
                                  setVendorSearchText(`${vendor.name}${vendor.companyName ? ' - ' + vendor.companyName : ''}`);
                                  setIsVendorDropdownOpen(false);
                                }}
                                style={{
                                  padding: '0.5rem 0.75rem',
                                  cursor: 'pointer',
                                  fontSize: '0.875rem',
                                  color: 'var(--text-header)',
                                  borderBottom: '1px solid var(--border)',
                                  transition: 'background 0.2s'
                                }}
                                onMouseEnter={(e) => e.target.style.background = 'var(--bg-main)'}
                                onMouseLeave={(e) => e.target.style.background = 'transparent'}
                              >
                                {vendor.name}{vendor.companyName ? ' - ' + vendor.companyName : ''}
                              </li>
                            )) : <li style={{ padding: '0.5rem 0.75rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>No matching vendors.</li>}
                          </ul>
                        )}
                      </div>
                      {formSubmitted && errors.clientId && (
                        <p style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: '0.25rem' }}>{errors.clientId}</p>
                      )}
                    </div>

                    <div style={{ flex: '1 1 280px' }}>
                      <label style={{ display: 'block', marginBottom: '0.25rem', fontWeight: 700, color: 'var(--text-header)', fontSize: '0.875rem' }}>
                        Invoice Date <span style={{ color: 'var(--danger)' }}>*</span>
                      </label>
                      <input
                        type="date"
                        name="invoiceDate"
                        value={invoiceForm.invoiceDate}
                        onChange={handleInputChange}
                        disabled={loading}
                        style={{
                          width: '100%',
                          padding: '0.5rem 0.75rem',
                          border: `1px solid ${errors.invoiceDate ? 'var(--danger)' : 'var(--border)'}`,
                          borderRadius: '6px',
                          fontSize: '0.875rem',
                          background: 'var(--bg-card)',
                          color: 'var(--text-header)'
                        }}
                      />
                      {formSubmitted && errors.invoiceDate && (
                        <p style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: '0.25rem' }}>{errors.invoiceDate}</p>
                      )}
                    </div>

                    <div style={{ flex: '1 1 280px' }}>
                      <label style={{ display: 'block', marginBottom: '0.25rem', fontWeight: 700, color: 'var(--text-header)', fontSize: '0.875rem' }}>
                        Transaction Description
                      </label>
                      <input
                        type="text"
                        name="transactionDescription"
                        value={invoiceForm.transactionDescription}
                        onChange={handleInputChange}
                        disabled={loading}
                        style={{
                          width: '100%',
                          padding: '0.5rem 0.75rem',
                          border: '1px solid var(--border)',
                          borderRadius: '6px',
                          fontSize: '0.875rem',
                          background: 'var(--bg-card)',
                          color: 'var(--text-header)',
                          outline: 'none'
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                      <h3 style={{ fontSize: '1rem', margin: 0, color: 'var(--text-header)' }}>Invoice Items</h3>
                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                        <MotionButton
                          type="button"
                          onClick={addItemRow}
                          disabled={loading}
                          style={{
                            padding: '0.25rem 0.75rem',
                            background: 'transparent',
                            color: 'var(--text-header)',
                            border: '1px solid var(--border)',
                            borderRadius: '6px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.25rem',
                            cursor: 'pointer',
                            fontWeight: 600,
                            fontSize: '0.875rem'
                          }}
                        >
                          <Plus size={14} /> Add Row
                        </MotionButton>
                        {!(invoiceForm.memos || []).length && (
                          <MotionButton
                            type="button"
                            onClick={addMemoRow}
                            disabled={loading}
                            style={{
                              padding: '0.25rem 0.75rem',
                              background: 'transparent',
                              color: 'var(--text-header)',
                              border: '1px solid var(--border)',
                              borderRadius: '6px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.25rem',
                              cursor: 'pointer',
                              fontWeight: 600,
                              fontSize: '0.875rem'
                            }}
                          >
                            <Plus size={14} /> Add Memo
                          </MotionButton>
                        )}
                      </div>
                    </div>

                    <div style={{ border: '1px solid var(--border)', borderRadius: '6px', overflow: 'visible' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize: '0.875rem' }}>
                        <thead style={{ background: 'var(--bg-main)' }}>
                          <tr>
                            <th style={{ padding: '0.5rem', textAlign: 'center', width: '8%' }}>Sr No</th>
                            <th style={{ padding: '0.5rem', textAlign: 'left', width: '25%' }}>Product</th>
                            <th style={{ padding: '0.5rem', textAlign: 'left', width: '40%' }}>Description</th>
                            <th style={{ padding: '0.5rem', textAlign: 'right', width: '18%' }}>Amount ($)</th>
                            <th style={{ padding: '0.5rem', textAlign: 'center', width: '10%' }}>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {invoiceForm.items.map((item, index) => (
                            <tr key={index} style={{ borderTop: '1px solid var(--border)' }}>
                              <td style={{ padding: '0.5rem', textAlign: 'center' }}>{index + 1}</td>
                              <td style={{ padding: '0.5rem' }}>
                                <div style={{ position: 'relative' }}>
                                  <input
                                    type="text"
                                    value={item.product ?? ''}
                                    onChange={(e) => {
                                      handleItemChange(index, 'product', e.target.value);
                                      setOpenProductDropdownIndex(e.target.value.length > 0 ? index : null);
                                    }}
                                    onFocus={(e) => {
                                      if (e.target.value.length > 0) setOpenProductDropdownIndex(index);
                                    }}
                                    onBlur={() => setTimeout(() => setOpenProductDropdownIndex(null), 200)}
                                    placeholder="Search or enter product"
                                    disabled={loading}
                                    style={{
                                      width: '100%',
                                      padding: '0.25rem 0.5rem',
                                      border: `1px solid ${formSubmitted && errors.itemErrors?.[index]?.product ? 'var(--danger)' : 'transparent'}`,
                                      borderRadius: '4px',
                                      background: 'var(--bg-card)',
                                      color: 'var(--text-header)',
                                      fontSize: '0.875rem',
                                      outline: 'none'
                                    }}
                                  />
                                  {openProductDropdownIndex === index && item.product && (
                                    <ul style={{
                                      position: 'absolute',
                                      top: '100%',
                                      left: 0,
                                      right: 0,
                                      maxHeight: '180px',
                                      overflowY: 'auto',
                                      background: 'var(--bg-card)',
                                      border: '1px solid var(--border)',
                                      borderRadius: '4px',
                                      marginTop: '4px',
                                      padding: 0,
                                      listStyle: 'none',
                                      zIndex: 20,
                                      boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)'
                                    }}>
                                      {productOptionsLoading ? <SkeletonOptionRows rows={3} /> : productOptions
                                        .filter((option) => option.toLowerCase().includes(item.product.trim().toLowerCase()))
                                        .map((option) => (
                                          <li
                                            key={option}
                                            onClick={() => {
                                              handleItemChange(index, 'product', option);
                                              setOpenProductDropdownIndex(null);
                                            }}
                                            style={{
                                              padding: '0.5rem 0.75rem',
                                              cursor: 'pointer',
                                              fontSize: '0.875rem',
                                              color: 'var(--text-header)',
                                              borderBottom: '1px solid var(--border)'
                                            }}
                                            onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-main)'}
                                            onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                          >
                                            {option}
                                          </li>
                                        ))}
                                      {!productOptionsLoading && productOptions.filter((option) => option.toLowerCase().includes(item.product.trim().toLowerCase())).length === 0 && <li style={{ padding: '0.5rem 0.75rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>No matching products.</li>}
                                    </ul>
                                  )}
                                </div>
                              </td>
                              <td style={{ padding: '0.5rem' }}>
                                <input
                                  type="text"
                                  value={item.description}
                                  onChange={(e) => handleItemChange(index, 'description', e.target.value)}
                                  placeholder="Enter description"
                                  style={{
                                    width: '100%',
                                    padding: '0.25rem 0.5rem',
                                    border: '1px solid transparent',
                                    borderRadius: '4px',
                                    background: 'transparent',
                                    color: 'var(--text-header)',
                                    fontSize: '0.875rem'
                                  }}
                                />
                              </td>
                              <td style={{ padding: '0.5rem' }}>
                                <input
                                  type="number"
                                  value={item.amount}
                                  onChange={(e) => handleItemChange(index, 'amount', e.target.value)}
                                  step="0.01"
                                  style={{
                                    width: '100%',
                                    padding: '0.25rem 0.5rem',
                                    border: `1px solid ${formSubmitted && errors.itemErrors?.[index]?.amount ? 'var(--danger)' : 'transparent'}`,
                                    borderRadius: '4px',
                                    background: 'transparent',
                                    color: 'var(--text-header)',
                                    textAlign: 'right',
                                    fontSize: '0.875rem',
                                    MozAppearance: 'textfield',
                                  }}
                                />
                              </td>
                              <td style={{ padding: '0.5rem', textAlign: 'center' }}>
                                {(invoiceForm.memos || []).length > 0 && (
                                  <MotionButton
                                    type="button"
                                    onClick={() => moveInvoiceItemToMemo(index)}
                                    disabled={loading}
                                    title="Move to Memo Items"
                                    aria-label={`Move invoice item ${index + 1} to Memo Items`}
                                    style={{ background: 'transparent', border: 'none', color: 'var(--primary)', cursor: loading ? 'not-allowed' : 'pointer', padding: '0.25rem' }}
                                  >
                                    <ArrowLeft size={16} />
                                  </MotionButton>
                                )}
                                <MotionButton
                                  type="button"
                                  onClick={() => removeItemRow(index)}
                                  disabled={invoiceForm.items.length === 1}
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: invoiceForm.items.length === 1 ? 'var(--text-muted)' : 'var(--danger)',
                                    cursor: invoiceForm.items.length === 1 ? 'not-allowed' : 'pointer',
                                    padding: '0.25rem'
                                  }}
                                >
                                  <Trash2 size={16} />
                                </MotionButton>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {formSubmitted && errors.items && (
                      <p style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: '0.25rem' }}>{errors.items}</p>
                    )}
                  </div>

                  {(invoiceForm.memos || []).map((memo, memoIndex) => (
                    <div key={memo.id || memoIndex} style={{ border: '1px solid var(--border)', borderRadius: '10px', padding: '0.9rem', background: 'var(--bg-main)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
                        <h3 style={{ margin: 0, color: 'var(--text-header)', fontSize: '1rem' }}>Memo Items</h3>
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                          <MotionButton
                            type="button"
                            onClick={() => addMemoItemRow(memoIndex)}
                            disabled={loading}
                            style={{ padding: '0.25rem 0.7rem', background: 'transparent', color: 'var(--text-header)', border: '1px solid var(--border)', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '0.25rem', cursor: loading ? 'not-allowed' : 'pointer', fontWeight: 600, fontSize: '0.875rem' }}
                          >
                            <Plus size={14} /> Add Row
                          </MotionButton>
                          <MotionButton
                            type="button"
                            onClick={() => removeMemoRow(memoIndex)}
                            disabled={loading}
                            style={{ padding: '0.25rem 0.7rem', background: 'transparent', color: 'var(--danger)', border: '1px solid var(--border)', borderRadius: '6px', cursor: loading ? 'not-allowed' : 'pointer', fontWeight: 600, fontSize: '0.875rem' }}
                          >
                            Delete Memo
                          </MotionButton>
                        </div>
                      </div>
                      <div style={{ border: '1px solid var(--border)', borderRadius: '8px', overflow: 'hidden' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize: '0.875rem' }}>
                          <thead style={{ background: 'var(--bg-card)' }}>
                            <tr>
                              <th style={{ padding: '0.5rem', textAlign: 'center', width: '8%' }}>Sr No</th>
                              <th style={{ padding: '0.5rem', textAlign: 'left', width: '25%' }}>Product</th>
                              <th style={{ padding: '0.5rem', textAlign: 'left', width: '40%' }}>Description</th>
                              <th style={{ padding: '0.5rem', textAlign: 'right', width: '18%' }}>Amount ($)</th>
                              <th style={{ padding: '0.5rem', textAlign: 'center', width: '10%' }}>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(Array.isArray(memo.memoItems) ? memo.memoItems : []).map((item, itemIndex) => (
                              <tr key={`${memo.id || memoIndex}-${itemIndex}`} style={{ borderTop: '1px solid var(--border)' }}>
                                <td style={{ padding: '0.5rem', textAlign: 'center' }}>{itemIndex + 1}</td>
                                <td style={{ padding: '0.5rem' }}>
                                  <select
                                    value={item.product ?? ''}
                                    onChange={(event) => handleMemoItemChange(memoIndex, itemIndex, 'product', event.target.value)}
                                    disabled={loading}
                                    style={{ width: '100%', padding: '0.35rem', border: '1px solid var(--border)', borderRadius: '4px', background: 'var(--bg-card)', color: 'var(--text-header)' }}
                                  >
                                    <option value="">Select Product</option>
                                    {productOptions.map((option) => <option key={option} value={option}>{option}</option>)}
                                  </select>
                                </td>
                                <td style={{ padding: '0.5rem' }}>
                                  <input
                                    type="text"
                                    value={item.description || ''}
                                    onChange={(event) => handleMemoItemChange(memoIndex, itemIndex, 'description', event.target.value)}
                                    placeholder="Enter description"
                                    disabled={loading}
                                    style={{ width: '100%', padding: '0.35rem', border: '1px solid var(--border)', borderRadius: '4px', background: 'var(--bg-card)', color: 'var(--text-header)' }}
                                  />
                                </td>
                                <td style={{ padding: '0.5rem' }}>
                                  <input
                                    type="number"
                                    value={item.amount}
                                    onChange={(event) => handleMemoItemChange(memoIndex, itemIndex, 'amount', event.target.value)}
                                    step="0.01"
                                    disabled={loading}
                                    style={{ width: '100%', padding: '0.35rem', border: '1px solid var(--border)', borderRadius: '4px', background: 'var(--bg-card)', color: 'var(--text-header)', textAlign: 'right' }}
                                  />
                                </td>
                                <td style={{ padding: '0.5rem', textAlign: 'center' }}>
                                  <MotionButton
                                    type="button"
                                    onClick={() => moveMemoItemToInvoice(memoIndex, itemIndex)}
                                    disabled={loading}
                                    title="Move to Invoice Items"
                                    aria-label={`Move memo item ${itemIndex + 1} to Invoice Items`}
                                    style={{ background: 'transparent', border: 'none', color: 'var(--primary)', cursor: loading ? 'not-allowed' : 'pointer', padding: '0.25rem' }}
                                  >
                                    <ArrowRight size={16} />
                                  </MotionButton>
                                  <MotionButton
                                    type="button"
                                    onClick={() => removeMemoItemRow(memoIndex, itemIndex)}
                                    disabled={loading || memo.memoItems.length === 1}
                                    title="Remove memo item"
                                    aria-label={`Remove memo item ${itemIndex + 1}`}
                                    style={{ background: 'transparent', border: 'none', color: memo.memoItems.length === 1 ? 'var(--text-muted)' : 'var(--danger)', cursor: loading || memo.memoItems.length === 1 ? 'not-allowed' : 'pointer', padding: '0.25rem' }}
                                  >
                                    <Trash2 size={16} />
                                  </MotionButton>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', gap: '0.75rem', flexWrap: 'wrap' }}>
                      <h3 style={{ fontSize: '1rem', margin: 0, color: 'var(--text-header)' }}>File Attachment</h3>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>Max 2 files</div>
                    </div>
                    <div
                      onDrop={handleAttachmentDrop}
                      onDragOver={handleAttachmentDragOver}
                      onDragLeave={handleAttachmentDragLeave}
                      style={{
                        border: `2px dashed ${isAttachmentDragging ? 'var(--primary)' : 'rgba(209, 213, 219, 0.95)'}`,
                        borderRadius: '16px',
                        padding: '1rem 0.75rem',
                        background: isAttachmentDragging ? 'rgba(37, 99, 235, 0.05)' : 'var(--bg-card)',
                        minHeight: '90px',
                        boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
                        transition: 'all 0.2s ease'
                      }}
                    >
                      <input
                        ref={attachmentInputRef}
                        id="purchase-invoice-attachment-input"
                        type="file"
                        accept={ATTACHMENT_ACCEPT}
                        multiple
                        onChange={handleAttachmentChange}
                        disabled={loading || (Array.isArray(invoiceForm.attachments) && invoiceForm.attachments.length >= 5)}
                        style={{ display: 'none' }}
                      />
                      {(invoiceForm.attachments?.length || 0) < 5 && (
                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.25rem',
                            textAlign: 'center'
                          }}
                        >
                          {!invoiceForm.attachments?.length && (
                            <>
                              <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-header)' }}>
                                Upload File
                              </div>
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.2, maxWidth: '420px' }}>
                                Drag and drop files here or click to upload
                              </div>
                              <div style={{
                                fontSize: '0.7rem',
                                color: 'var(--text-muted)'
                              }}>
                                Supported formats: JPEG, JPG, PNG, GIF, WebP, SVG, PDF up to 25 MB each
                              </div>
                            </>
                          )}
                          <MotionButton
                            type="button"
                            onClick={openAttachmentPicker}
                            disabled={loading}
                            style={{
                              marginTop: '0.2rem',
                              padding: '0.4rem 1rem',
                              borderRadius: '10px',
                              background: 'linear-gradient(180deg, #4c7cf0 0%, #315be0 100%)',
                              color: '#fff',
                              fontWeight: 700,
                              fontSize: '0.8rem',
                              boxShadow: '0 10px 20px rgba(49, 91, 224, 0.22)',
                              border: 'none',
                              cursor: loading ? 'not-allowed' : 'pointer',
                              opacity: loading ? 0.7 : 1
                            }}
                          >
                            Browse Files
                          </MotionButton>
                        </div>
                      )}
                      <div style={{ marginTop: '0.5rem', textAlign: 'center', fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                        {invoiceForm.attachments?.length || 0}/2 selected
                      </div>
                      <div style={{ marginTop: '0.5rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '200px', overflowY: 'auto' }}>
                        {(invoiceForm.attachments || []).map((attachment, index) => (
                          <div
                            key={`${attachment.name}-${index}`}
                            style={{
                              border: '1px solid var(--border)',
                              borderRadius: '14px',
                              background: 'var(--bg-card)',
                              padding: '0.65rem',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.5rem'
                            }}
                          >
                            <div style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '8px',
                              border: '1px solid var(--border)',
                              background: 'var(--bg-main)',
                              display: 'grid',
                              placeItems: 'center',
                              color: 'var(--text-muted)',
                              flex: '0 0 auto'
                            }}>
                              {String(attachment.type || '').startsWith('image/') ? <ImageIcon size={18} /> : <FileText size={18} />}
                            </div>

                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontSize: '0.85rem', fontWeight: 500, color: 'var(--text-header)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={attachment.name}>
                                {attachment.name}
                              </div>
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
                                {formatFileSize(attachment.size)}
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: '0 0 auto' }}>
                              <button
                                type="button"
                                style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', padding: 0, display: 'grid', placeItems: 'center' }}
                                title="More"
                              >
                                <MoreHorizontal size={20} />
                              </button>
                              <a
                                href={attachment.dataUrl}
                                download={attachment.name}
                                style={{ color: 'var(--text-muted)', display: 'grid', placeItems: 'center' }}
                                title="Download"
                              >
                                <Download size={18} />
                              </a>
                              <button
                                type="button"
                                onClick={() => removeAttachment(index)}
                                style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', padding: 0, display: 'grid', placeItems: 'center' }}
                                title="Remove file"
                              >
                                <X size={20} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                      {attachmentError && (
                        <p style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: '0.5rem' }}>{attachmentError}</p>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'flex-end', flexDirection: 'column', gap: '0.75rem' }}>
                    <div style={{
                      background: 'var(--primary-light, #eef2ff)',
                      padding: '0.75rem 1.25rem',
                      borderRadius: '6px',
                      border: '1px solid var(--primary-border, #c7d2fe)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem'
                    }}>
                      <span style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-header)' }}>Total Amount:</span>
                      <span style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--primary)' }}>
                        ${invoiceForm.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>

                    <div style={{ display: 'flex', gap: '0.75rem' }}>
                      {!editingInvoiceId && (
                        <MotionButton
                          type="button"
                          onClick={handleCancelEdit}
                          disabled={loading}
                          style={{
                            padding: '0.5rem 1rem',
                            background: 'var(--bg-main)',
                            color: 'var(--text-header)',
                            border: '1px solid var(--border)',
                            borderRadius: '6px',
                            fontWeight: 700,
                            fontSize: '0.875rem',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.25rem'
                          }}
                        >
                          <RotateCcw size={14} /> Reset
                        </MotionButton>
                      )}
                      <MotionButton
                        type="submit"
                        disabled={loading}
                        style={{
                          padding: '0.5rem 1rem',
                          background: 'var(--primary)',
                          color: 'white',
                          border: 'none',
                          borderRadius: '6px',
                          fontWeight: 700,
                          fontSize: '0.875rem',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.25rem'
                        }}
                      >
                        <Save size={14} />
                        {loading ? 'Saving...' : editingInvoiceId ? 'Update Invoice' : 'Save Invoice'}
                      </MotionButton>
                    </div>
                  </div>
                </form>
              </motion.div>
            </motion.div>
          </ActionMenuPortal>
        )}
      </AnimatePresence>

      {/* Invoice List */}
      {(
        <div className="card invoice-desktop-list" style={{ margin: '0 auto 0', width: '100%', padding: '1.5rem', contentVisibility: 'auto', containIntrinsicSize: 'auto 700px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.75rem', flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, color: 'var(--text-header)', fontSize: '1.25rem' }}>Invoice List</h2>

            {/* Search Bar */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              background: 'var(--bg-main)',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              padding: '0.35rem 0.6rem',
              width: 'min(420px, 100%)',
              flex: '0 0 auto',
              marginLeft: 'auto'
            }}>
              <Search size={14} color="var(--text-muted)" style={{ marginRight: '0.4rem' }} />
              <input
                type="text"
                placeholder="Search invoice fields or keywords..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  outline: 'none',
                  width: '100%',
                  fontSize: '0.8125rem',
                  color: 'var(--text-header)'
                }}
              />
            </div>
          </div>

          {listLoading ? (
            <LoadingSkeleton loading name="purchase-invoice-list" fallback={isMobile ? <SkeletonCardList rows={4} /> : <SkeletonTable columns={['5%', '20%', '10%', '30%', '10%', '5%']} rows={5} />} />
          ) : invoices.length === 0 ? (
            <EmptyDataCard />
          ) : (
            <div>
              {/* Mobile/Tablet Card View */}
              {isMobile ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {invoices.map((invoice) => {
                    const name =
                      invoice.vendorId?.vendorName ||
                      invoice.vendorId?.customerName ||
                      `${invoice.vendorId?.firstName || ''} ${invoice.vendorId?.lastName || ''}`.replace(/\s+/g, ' ').trim() ||
                      'Unknown';
                    const label = invoice.vendorId?.id ? `${name} (${invoice.vendorId.id})` : name;
                    const dateLabel = formatDateDDMMMYYYY(invoice.invoiceDate);
                    const amountLabel = `$${invoice.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                    const descriptionLabel = getInvoiceListDescription(invoice);

                    return (
                      <div
                        key={invoice._id}
                        style={{
                          border: '1px solid var(--border)',
                          borderRadius: '12px',
                          padding: '1rem',
                          background: 'var(--bg-card)'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', marginBottom: '0.75rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: 1, minWidth: 0 }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{
                                fontSize: '1rem',
                                fontWeight: 800,
                                color: 'var(--text-header)',
                                marginBottom: '0.25rem'
                              }}>
                                {invoice.invoiceNumber || '-'}
                              </div>
                              <div style={{
                                fontSize: '0.875rem',
                                color: 'var(--text-muted)',
                                fontWeight: 600
                              }}>
                                {label}
                              </div>
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', position: 'relative' }}>
                            <MotionButton
                              onClick={async (e) => {
                                e.stopPropagation();
                                await handleDeleteInvoice(invoice._id);
                              }}
                              style={{
                                padding: '0.25rem',
                                background: 'transparent',
                                border: 'none',
                                borderRadius: '6px',
                                cursor: 'pointer',
                                color: 'var(--danger)',
                                transition: 'all 0.2s'
                              }}
                              title="Delete"
                            >
                              <Trash2 size={16} />
                            </MotionButton>
                            <MotionButton
                              onClick={(e) => {
                                e.stopPropagation();
                                if (openDropdownId === invoice._id) {
                                  closeActionDropdown();
                                } else {
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  dropdownAnchorRectRef.current = rect;
                                  const { top, left, shouldOpenUp } = getActionDropdownPosition({
                                    rect,
                                    dropdownWidth: 260,
                                    dropdownHeight: 320
                                  });
                                  setDropdownPosition({ top, left });
                                  setDropdownUp(shouldOpenUp);
                                  setDropdownInvoice(invoice);
                                  setOpenDropdownId(invoice._id);
                                  setAttachmentsMenuOpen(false);
                                }
                              }}
                              style={{
                                padding: '0.25rem',
                                background: 'transparent',
                                border: 'none',
                                borderRadius: '6px',
                                cursor: 'pointer',
                                color: 'var(--text-muted)',
                                transition: 'all 0.2s'
                              }}
                              title="Actions"
                            >
                              <MoreVertical size={16} />
                            </MotionButton>
                          </div>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 700, minWidth: '70px' }}>Date:</div>
                            <div style={{ fontSize: '0.875rem', color: 'var(--text-main)', fontWeight: 600 }}>{dateLabel}</div>
                          </div>
                          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 700, minWidth: '70px' }}>Amount:</div>
                            <div style={{ fontSize: '0.875rem', color: 'var(--danger)', fontWeight: 800 }}>{amountLabel}</div>
                          </div>
                          {descriptionLabel && (
                            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', minWidth: 0 }}>
                              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 700, minWidth: '70px' }}>Description:</div>
                              <div title={descriptionLabel} style={{ flex: 1, minWidth: 0, overflow: 'hidden', fontSize: '0.875rem', color: 'var(--text-main)', fontWeight: 600 }}>
                                {descriptionLabel.split('\n').map((line, index) => (
                                  <div key={index} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{line}</div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* Desktop Table View */
                <div style={{ overflowX: 'auto', border: isAdmin ? '1px solid var(--border)' : 'none', borderRadius: '10px' }}>
                  <table style={{ width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', fontSize: '0.80rem' }}>
                    <thead>
                      <tr style={{ borderBottom: '2px solid var(--border)' }}>
                        <th
                          onClick={() => handleSort('invoiceNumber')}
                          style={{ width: '5%', textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-header)', fontWeight: 700, cursor: 'pointer', userSelect: 'none', borderRight: isAdmin ? '1px solid var(--border)' : 'none' }}
                        >
                          INV No {sortColumn === 'invoiceNumber' && (sortOrder === 'asc' ? '↑' : '↓')}
                        </th>
                        <th
                          onClick={() => handleSort('clientId')}
                          style={{ width: '20%', textAlign: 'left', padding: '0.35rem 0.35rem', color: 'var(--text-header)', fontWeight: 700, cursor: 'pointer', userSelect: 'none', borderRight: isAdmin ? '1px solid var(--border)' : 'none' }}
                        >
                          Vendor Name {sortColumn === 'clientId' && (sortOrder === 'asc' ? '↑' : '↓')}
                        </th>
                        <th
                          onClick={() => handleSort('invoiceDate')}
                          style={{ width: '10%', textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-header)', fontWeight: 700, cursor: 'pointer', userSelect: 'none', borderRight: isAdmin ? '1px solid var(--border)' : 'none' }}
                        >
                          Date {sortColumn === 'invoiceDate' && (sortOrder === 'asc' ? '↑' : '↓')}
                        </th>
                        <th
                          onClick={() => handleSort('transactionDescription')}
                          style={{ width: '30%', textAlign: 'left', padding: '0.35rem 0.35rem', color: 'var(--text-header)', fontWeight: 700, cursor: 'pointer', userSelect: 'none', borderRight: isAdmin ? '1px solid var(--border)' : 'none' }}
                        >
                          Description {sortColumn === 'transactionDescription' && (sortOrder === 'asc' ? '↑' : '↓')}
                        </th>
                        <th
                          onClick={() => handleSort('totalAmount')}
                          style={{ width: '10%', textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-header)', fontWeight: 700, cursor: 'pointer', userSelect: 'none', borderRight: isAdmin ? '1px solid var(--border)' : 'none' }}
                        >
                          Amount {sortColumn === 'totalAmount' && (sortOrder === 'asc' ? '↑' : '↓')}
                        </th>
                        <th style={{ width: '5%', textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-header)', fontWeight: 700, borderRight: isAdmin ? '1px solid var(--border)' : 'none' }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoices.map((invoice) => {
                        const label = getClientDisplayLabel(invoice.vendorId)
                        const dateLabel = formatDateDDMMMYYYY(invoice.invoiceDate)
                        const amountLabel = `$${invoice.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                        const descriptionLabel = getInvoiceListDescription(invoice);

                        return (
                          <tr key={invoice._id} style={{ borderBottom: '1px solid var(--border)' }}>
                            <td style={{ width: '5%', textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-main)', borderRight: isAdmin ? '1px solid var(--border)' : 'none' }} title={String(invoice.invoiceNumber || '')}>
                              {truncateText(invoice.invoiceNumber || '')}
                            </td>
                            <td
                              style={{
                                width: '20%',
                                textAlign: 'left',
                                padding: '0.35rem 0.35rem',
                                color: 'var(--text-main)',
                                borderRight: isAdmin ? '1px solid var(--border)' : 'none',
                                whiteSpace: 'normal',
                                overflowWrap: 'anywhere',
                                wordBreak: 'break-word',
                                minWidth: '220px'
                              }}
                              title={String(label)}
                            >
                              {label || '-'}
                            </td>
                            <td style={{ width: '10%', textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-main)', borderRight: isAdmin ? '1px solid var(--border)' : 'none' }} title={dateLabel}>
                              {dateLabel}
                            </td>
                            <td style={{ width: '30%', textAlign: 'left', padding: '0.35rem 0.35rem', color: 'var(--text-main)', borderRight: isAdmin ? '1px solid var(--border)' : 'none', overflow: 'hidden' }} title={descriptionLabel}>
                              {descriptionLabel ? descriptionLabel.split('\n').map((line, index) => (
                                <div key={index} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{line}</div>
                              )) : '-'}
                            </td>
                            <td style={{ width: '10%', textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-main)', borderRight: isAdmin ? '1px solid var(--border)' : 'none' }} title={amountLabel}>
                              {amountLabel}
                            </td>
                            <td style={{ width: '5%', textAlign: 'center', padding: '0.35rem 0.35rem' }}>
                              <div style={{ position: 'relative' }}>
                                <MotionButton
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (openDropdownId === invoice._id) {
                                      closeActionDropdown();
                                    } else {
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      dropdownAnchorRectRef.current = rect;
                                      const { top, left, shouldOpenUp } = getActionDropdownPosition({
                                        rect,
                                        dropdownWidth: 260,
                                        dropdownHeight: 320
                                      });
                                      setDropdownPosition({ top, left });
                                      setDropdownUp(shouldOpenUp);
                                      setDropdownInvoice(invoice);
                                      setOpenDropdownId(invoice._id);
                                      setAttachmentsMenuOpen(false);
                                    }
                                  }}
                                  style={{
                                    padding: '0.25rem',
                                    background: 'transparent',
                                    border: 'none',
                                    borderRadius: '6px',
                                    cursor: 'pointer',
                                    color: 'var(--text-muted)',
                                    transition: 'all 0.2s',
                                  }}
                                  title="Actions"
                                >
                                  <MoreVertical size={16} />
                                </MotionButton>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Pagination */}
              {totalPages > 1 && (
                <div style={{
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  gap: '0.5rem',
                  marginTop: '1.5rem',
                  flexWrap: 'wrap'
                }}>
                  <MotionButton
                    onClick={() => fetchInvoices(currentPage - 1, searchQuery)}
                    disabled={currentPage === 1}
                    style={{
                      padding: '0.5rem 1rem',
                      background: 'var(--bg-main)',
                      color: 'var(--text-header)',
                      border: '1px solid var(--border)',
                      borderRadius: '6px',
                      cursor: currentPage === 1 ? 'not-allowed' : 'pointer',
                      opacity: currentPage === 1 ? 0.5 : 1,
                      transition: 'all 0.2s'
                    }}
                  >
                    Previous
                  </MotionButton>

                  {Array.from({ length: totalPages }, (_, i) => i + 1).map(page => (
                    <MotionButton
                      key={page}
                      onClick={() => fetchInvoices(page, searchQuery)}
                      disabled={page === currentPage}
                      style={{
                        padding: '0.5rem 1rem',
                        background: page === currentPage ? 'var(--primary)' : 'var(--bg-main)',
                        color: page === currentPage ? 'white' : 'var(--text-header)',
                        border: '1px solid var(--border)',
                        borderRadius: '6px',
                        cursor: page === currentPage ? 'not-allowed' : 'pointer',
                        transition: 'all 0.2s',
                        fontWeight: page === currentPage ? 700 : 400
                      }}
                    >
                      {page}
                    </MotionButton>
                  ))}

                  <MotionButton
                    onClick={() => fetchInvoices(currentPage + 1, searchQuery)}
                    disabled={currentPage === totalPages}
                    style={{
                      padding: '0.5rem 1rem',
                      background: 'var(--bg-main)',
                      color: 'var(--text-header)',
                      border: '1px solid var(--border)',
                      borderRadius: '6px',
                      cursor: currentPage === totalPages ? 'not-allowed' : 'pointer',
                      opacity: currentPage === totalPages ? 0.5 : 1,
                      transition: 'all 0.2s'
                    }}
                  >
                    Next
                  </MotionButton>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <AnimatePresence>
        {infoOpen && (
          <ActionMenuPortal>
            <motion.div
              style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(0,0,0,0.55)',
                zIndex: 9999,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '1rem'
              }}
              initial={overlayMotion.initial}
              animate={overlayMotion.animate}
              exit={overlayMotion.exit}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) closeInfo()
              }}
            >
              <motion.div
                className="card"
                style={{
                  width: 'min(700px, 96vw)',
                  maxHeight: '88vh',
                  overflow: 'auto',
                  padding: '1.25rem'
                }}
                initial={modalMotion.initial}
                animate={modalMotion.animate}
                exit={modalMotion.exit}
                transition={{ duration: 0.24, ease: 'easeOut' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem' }}>
                  <div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 900, color: 'var(--text-header)' }}>Invoice Details</div>
                    <div style={{ marginTop: 2, fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                      {infoInvoice?.invoiceNumber ? `Invoice • ${infoInvoice.invoiceNumber}` : 'Invoice'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <MotionButton
                      type="button"
                      onClick={refreshInfo}
                      disabled={infoLoading}
                      style={{
                        border: '1px solid var(--border)',
                        background: 'transparent',
                        borderRadius: 10,
                        padding: '0.45rem',
                        cursor: infoLoading ? 'not-allowed' : 'pointer',
                        color: 'var(--text-muted)',
                        opacity: infoLoading ? 0.6 : 1
                      }}
                      title="Refresh"
                    >
                      <RotateCcw size={18} />
                    </MotionButton>
                    <MotionButton
                      type="button"
                      onClick={closeInfo}
                      style={{ border: '1px solid var(--border)', background: 'transparent', borderRadius: 10, padding: '0.45rem', cursor: 'pointer', color: 'var(--text-muted)' }}
                      title="Close"
                    >
                      <X size={18} />
                    </MotionButton>
                  </div>
                </div>

                <div style={{ marginTop: '1.5rem' }}>
                  {/* Client Details */}
                  <div style={{ marginBottom: '1.5rem' }}>
                    <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-header)', marginBottom: '0.75rem' }}>Client Details</div>
                    <div style={{ background: 'var(--bg-main)', padding: '1rem', borderRadius: '10px', border: '1px solid var(--border)' }}>
                      <div style={{ display: 'grid', gap: '0.75rem' }}>
                        {(() => {
                          const client = infoInvoice?.vendorId;
                          const invoiceDate = formatDateMMDDYYYY(infoInvoice?.invoiceDate);
                          const transactionDesc = infoInvoice?.transactionDescription || '-';

                          return (
                            <>
                              {client?.customerName && (
                                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                  <span style={{ color: 'var(--text-muted)', fontWeight: 600, fontSize: '0.875rem' }}>Name</span>
                                  <span style={{ color: 'var(--text-header)', fontWeight: 700, fontSize: '0.875rem' }}>{client.customerName}</span>
                                </div>
                              )}
                              {client?.vendorName && (
                                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                  <span style={{ color: 'var(--text-muted)', fontWeight: 600, fontSize: '0.875rem' }}>Name</span>
                                  <span style={{ color: 'var(--text-header)', fontWeight: 700, fontSize: '0.875rem' }}>{client.vendorName}</span>
                                </div>
                              )}
                              {client?.id && (
                                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                  <span style={{ color: 'var(--text-muted)', fontWeight: 600, fontSize: '0.875rem' }}>Client ID</span>
                                  <span style={{ color: 'var(--text-header)', fontWeight: 700, fontSize: '0.875rem' }}>{client.id}</span>
                                </div>
                              )}
                              {infoInvoice?.clientType && (
                                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                  <span style={{ color: 'var(--text-muted)', fontWeight: 600, fontSize: '0.875rem' }}>Type</span>
                                  <span style={{ color: 'var(--text-header)', fontWeight: 700, fontSize: '0.875rem', textTransform: 'capitalize' }}>{infoInvoice.clientType}</span>
                                </div>
                              )}
                              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <span style={{ color: 'var(--text-muted)', fontWeight: 600, fontSize: '0.875rem' }}>Invoice Date</span>
                                <span style={{ color: 'var(--text-header)', fontWeight: 700, fontSize: '0.875rem' }}>{invoiceDate}</span>
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <span style={{ color: 'var(--text-muted)', fontWeight: 600, fontSize: '0.875rem' }}>Description</span>
                                <span style={{ color: 'var(--text-header)', fontWeight: 700, fontSize: '0.875rem' }}>{transactionDesc}</span>
                              </div>
                            </>
                          )
                        })()}
                      </div>
                    </div>
                  </div>

                  {(Array.isArray(infoInvoice?.memos) ? infoInvoice.memos : []).some((memo) => memo.memoItems?.length > 0) && (
                    <div>
                      <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-header)', marginBottom: '0.75rem' }}>Memo Items (not included in total)</div>
                      <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: '10px' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                          <thead>
                            <tr style={{ borderBottom: '1px solid var(--border)', background: 'var(--bg-main)' }}>
                              <th style={{ textAlign: 'left', padding: '0.75rem', color: 'var(--text-header)', fontWeight: 700, fontSize: '0.875rem' }}>Product</th>
                              <th style={{ textAlign: 'left', padding: '0.75rem', color: 'var(--text-header)', fontWeight: 700, fontSize: '0.875rem' }}>Description</th>
                              <th style={{ textAlign: 'right', padding: '0.75rem', color: 'var(--text-header)', fontWeight: 700, fontSize: '0.875rem' }}>Amount</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(Array.isArray(infoInvoice?.memos) ? infoInvoice.memos : []).flatMap((memo) => memo.memoItems || []).map((item, index, items) => (
                              <tr key={index} style={{ borderBottom: index < items.length - 1 ? '1px solid var(--border)' : 'none' }}>
                                <td style={{ padding: '0.75rem', color: 'var(--text-main)', fontSize: '0.875rem' }}>{item.product || '-'}</td>
                                <td style={{ padding: '0.75rem', color: 'var(--text-main)', fontSize: '0.875rem' }}>{item.description || '-'}</td>
                                <td style={{ padding: '0.75rem', textAlign: 'right', color: 'var(--text-main)', fontSize: '0.875rem', fontWeight: 700 }}>
                                  ${Number(item.amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Items Table */}
                  <div>
                    <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-header)', marginBottom: '0.75rem' }}>Items</div>
                    <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: '10px' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                        <thead>
                          <tr style={{ borderBottom: '1px solid var(--border)', background: 'var(--bg-main)' }}>
                            <th style={{ textAlign: 'left', padding: '0.75rem', color: 'var(--text-header)', fontWeight: 700, fontSize: '0.875rem' }}>Product</th>
                            <th style={{ textAlign: 'left', padding: '0.75rem', color: 'var(--text-header)', fontWeight: 700, fontSize: '0.875rem' }}>Description</th>
                            <th style={{ textAlign: 'right', padding: '0.75rem', color: 'var(--text-header)', fontWeight: 700, fontSize: '0.875rem' }}>Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(() => {
                            const items = infoInvoice?.items || [];
                            if (items.length === 0) {
                              return (
                                <tr>
                                  <td colSpan={3} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>No items found</td>
                                </tr>
                              )
                            }
                            return (
                              <>
                                {items.map((item, idx) => (
                                  <tr key={idx} style={{ borderBottom: idx < items.length - 1 ? '1px solid var(--border)' : 'none' }}>
                                    <td style={{ padding: '0.75rem', color: 'var(--text-main)', fontSize: '0.875rem' }}>{item.product || '-'}</td>
                                    <td style={{ padding: '0.75rem', color: 'var(--text-main)', fontSize: '0.875rem' }}>{item.description || '-'}</td>
                                    <td style={{ padding: '0.75rem', textAlign: 'right', color: 'var(--text-main)', fontSize: '0.875rem', fontWeight: 700 }}>
                                      ${item.amount ? item.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0.00'}
                                    </td>
                                  </tr>
                                ))}
                                <tr style={{ borderTop: '2px solid var(--border)', background: 'var(--bg-main)' }}>
                                  <td colSpan={2} style={{ textAlign: 'right', padding: '0.75rem', color: 'var(--text-header)', fontWeight: 800, fontSize: '0.9rem' }}>Total</td>
                                  <td style={{ textAlign: 'right', padding: '0.75rem', color: 'var(--danger)', fontWeight: 900, fontSize: '0.95rem' }}>
                                    ${infoInvoice?.totalAmount ? infoInvoice.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0.00'}
                                  </td>
                                </tr>
                              </>
                            )
                          })()}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          </ActionMenuPortal>
        )}
      </AnimatePresence>

      {invoiceHistoryOpen && isAdmin && (
        <ActionMenuPortal>
          <div
            style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 100000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setInvoiceHistoryOpen(false);
            }}
          >
            <div className="card" style={{ width: 'min(980px, 96vw)', maxHeight: '85vh', overflow: 'auto', padding: '1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
                <div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-header)' }}>Invoice History</div>
                  <div style={{ marginTop: '0.2rem', color: 'var(--text-muted)', fontSize: '0.82rem' }}>{dropdownInvoice?.invoiceNumber || 'Invoice'}</div>
                </div>
                <MotionButton type="button" onClick={() => setInvoiceHistoryOpen(false)} style={{ border: '1px solid var(--border)', background: 'transparent', borderRadius: 8, padding: '0.35rem', cursor: 'pointer', color: 'var(--text-muted)' }} title="Close">
                  <X size={18} />
                </MotionButton>
              </div>
              {invoiceHistoryLoading ? (
                <div style={{ marginTop: '1rem' }}><SkeletonDetail rows={4} /><SkeletonTable columns={['16%', '21%', '21%', '21%', '21%']} rows={3} /></div>
              ) : invoiceHistory ? (
                <div style={{ marginTop: '1rem' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', marginBottom: '1rem', fontSize: '0.72rem' }}>
                    <div><div style={{ color: 'var(--text-muted)', fontSize: '0.68rem', fontWeight: 700 }}>Created By</div><div style={{ color: 'var(--text-main)' }}>{invoiceHistory.createdBy || '-'}</div></div>
                    <div><div style={{ color: 'var(--text-muted)', fontSize: '0.68rem', fontWeight: 700 }}>Created Date &amp; Time</div><div style={{ color: 'var(--text-main)' }}>{invoiceHistory.createdAt ? new Date(invoiceHistory.createdAt).toLocaleString('en-US') : '-'}</div></div>
                    <div><div style={{ color: 'var(--text-muted)', fontSize: '0.68rem', fontWeight: 700 }}>Updated By</div><div style={{ color: 'var(--text-main)' }}>{invoiceHistory.updatedBy || '-'}</div></div>
                    <div><div style={{ color: 'var(--text-muted)', fontSize: '0.68rem', fontWeight: 700 }}>Updated Date &amp; Time</div><div style={{ color: 'var(--text-main)' }}>{invoiceHistory.updatedAt ? new Date(invoiceHistory.updatedAt).toLocaleString('en-US') : '-'}</div></div>
                  </div>
                  <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.72rem' }}>
                      <thead><tr style={{ background: 'var(--bg-main)' }}>
                        {['Field Name', 'Old Value', 'New Value', 'Changed By', 'Changed Date & Time'].map((label) => <th key={label} style={{ textAlign: 'left', padding: '0.45rem', border: '1px solid var(--border)', color: 'var(--text-header)', fontSize: '0.7rem' }}>{label}</th>)}
                      </tr></thead>
                      <tbody>
                        {paginatedHistoryRows.length > 0 ? paginatedHistoryRows.map((change, index) => (
                          <tr key={`${change.field}-${change.at}-${index}`}>
                            <td style={{ padding: '0.45rem', border: '1px solid var(--border)', color: 'var(--text-header)', fontWeight: 700, fontSize: '0.7rem' }}>{change.field}</td>
                            <td style={{ padding: '0.45rem', border: '1px solid var(--border)', color: 'var(--text-main)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '0.7rem' }}>{change.from || '-'}</td>
                            <td style={{ padding: '0.45rem', border: '1px solid var(--border)', color: 'var(--text-main)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '0.7rem' }}>{change.to || '-'}</td>
                            <td style={{ padding: '0.45rem', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.7rem' }}>{change.userName || '-'}</td>
                            <td style={{ padding: '0.45rem', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '0.7rem' }}>{change.at ? new Date(change.at).toLocaleString('en-US') : '-'}</td>
                          </tr>
                        )) : <tr><td colSpan={5} style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-muted)' }}>No field changes recorded.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                  {historyRows.length > historyPageSize && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginTop: '0.85rem', flexWrap: 'wrap', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      <div>Showing {Math.min((currentHistoryPage - 1) * historyPageSize + 1, historyRows.length)}-{Math.min(currentHistoryPage * historyPageSize, historyRows.length)} of {historyRows.length}</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <button type="button" onClick={() => setInvoiceHistoryPage((prev) => Math.max(1, prev - 1))} disabled={currentHistoryPage === 1} style={{ padding: '0.35rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border)', background: currentHistoryPage === 1 ? 'var(--bg-main)' : 'var(--bg-card)', color: 'var(--text-header)', cursor: currentHistoryPage === 1 ? 'not-allowed' : 'pointer', opacity: currentHistoryPage === 1 ? 0.6 : 1 }}>Previous</button>
                        <span>Page {currentHistoryPage} / {historyTotalPages}</span>
                        <button type="button" onClick={() => setInvoiceHistoryPage((prev) => Math.min(historyTotalPages, prev + 1))} disabled={currentHistoryPage >= historyTotalPages} style={{ padding: '0.35rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border)', background: currentHistoryPage >= historyTotalPages ? 'var(--bg-main)' : 'var(--bg-card)', color: 'var(--text-header)', cursor: currentHistoryPage >= historyTotalPages ? 'not-allowed' : 'pointer', opacity: currentHistoryPage >= historyTotalPages ? 0.6 : 1 }}>Next</button>
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        </ActionMenuPortal>
      )}

      {/* Dropdown Menu */}
      {openDropdownId && dropdownInvoice && (
        <ActionMenuPortal>
          {(() => {
            const attachmentMenuItems = getAttachmentMenuItems(dropdownInvoice.attachments || []);

            return (
              <div
                ref={dropdownRef}
                style={{
                  position: 'fixed',
                  top: dropdownPosition.top,
                  left: dropdownPosition.left,
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                  zIndex: 99999,
                  width: 'min(260px, calc(100vw - 16px))',
                  minWidth: 'min(220px, calc(100vw - 16px))',
                  maxWidth: 'calc(100vw - 16px)',
                  maxHeight: 'min(320px, 70vh)',
                  overflowY: 'auto'
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <MotionButton
                  onClick={(e) => {
                    e.stopPropagation();
                    setInfoInvoice(dropdownInvoice);
                    setInfoOpen(true);
                    closeActionDropdown();
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '0.375rem 0.75rem',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-header)',
                    fontSize: '0.875rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    transition: 'all 0.2s'
                  }}
                >
                  <Eye size={14} />
                  View
                </MotionButton>
                {isAdmin && (
                  <MotionButton
                    onClick={(e) => {
                      e.stopPropagation();
                      openInvoiceHistory(dropdownInvoice);
                      setOpenDropdownId(null);
                      setDropdownInvoice(null);
                    }}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '0.375rem 0.75rem',
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--text-header)',
                      fontSize: '0.875rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem'
                    }}
                  >
                    <Clock3 size={14} />
                    Invoice History
                  </MotionButton>
                )}
                <MotionButton
                  onClick={(e) => {
                    e.stopPropagation();
                    if (attachmentMenuItems.length > 0) {
                      setAttachmentsMenuOpen(prev => !prev);
                    }
                  }}
                  disabled={attachmentMenuItems.length === 0}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '0.375rem 0.75rem',
                    background: attachmentsMenuOpen ? 'var(--bg-main)' : 'transparent',
                    border: 'none',
                    cursor: attachmentMenuItems.length === 0 ? 'not-allowed' : 'pointer',
                    color: attachmentMenuItems.length === 0 ? 'var(--text-muted)' : 'var(--text-header)',
                    fontSize: '0.875rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    transition: 'all 0.2s',
                    opacity: attachmentMenuItems.length === 0 ? 0.7 : 1
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <ImageIcon size={14} />
                    View Attachments
                  </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 700 }}>
                    {attachmentMenuItems.length}
                  </span>
                </MotionButton>
                {attachmentsMenuOpen && attachmentMenuItems.length > 0 && (
                  <div style={{ borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)', padding: '0.35rem 0' }}>
                    {attachmentMenuItems.map(({ attachment, label }, index) => (
                      <MotionButton
                        key={`${attachment.name || 'attachment'}-${index}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openAttachmentPreview(attachment);
                        }}
                        style={{
                          width: '100%',
                          textAlign: 'left',
                          padding: '0.45rem 0.75rem',
                          background: 'transparent',
                          border: 'none',
                          cursor: 'pointer',
                          color: 'var(--text-header)',
                          fontSize: '0.84rem',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.5rem',
                          transition: 'all 0.2s'
                        }}
                        title={attachment.name || label}
                      >
                        {isImageAttachment(attachment) ? <ImageIcon size={13} /> : <FileText size={13} />}
                        <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: 0 }}>
                          <span>{label}</span>
                          <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '180px' }}>
                            {attachment.name || 'Unnamed file'}
                          </span>
                        </span>
                      </MotionButton>
                    ))}
                  </div>
                )}
                <MotionButton
                  onClick={(e) => {
                    e.stopPropagation();
                    handleEditInvoice(dropdownInvoice);
                    closeActionDropdown();
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '0.375rem 0.75rem',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-header)',
                    fontSize: '0.875rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    transition: 'all 0.2s'
                  }}
                >
                  <Edit2 size={14} />
                  Edit
                </MotionButton>
                <MotionButton
                  onClick={(e) => {
                    e.stopPropagation();
                    generatePurchaseInvoicePDF(dropdownInvoice);
                    closeActionDropdown();
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '0.375rem 0.75rem',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-header)',
                    fontSize: '0.875rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    transition: 'all 0.2s'
                  }}
                >
                  <Eye size={14} />
                  PDF
                </MotionButton>
                <MotionButton
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteInvoice(dropdownInvoice._id);
                    closeActionDropdown();
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '0.375rem 0.75rem',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--danger)',
                    fontSize: '0.875rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    transition: 'all 0.2s'
                  }}
                >
                  <Trash2 size={14} />
                  Delete
                </MotionButton>
              </div>
            )
          })()}
        </ActionMenuPortal>
      )}

      {attachmentViewerOpen && selectedAttachment && (
        <ActionMenuPortal>
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0,0,0,0.78)',
              zIndex: 100000,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '1rem'
            }}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) closeAttachmentPreview()
            }}
          >
            <div
              style={{
                width: isPdfAttachment(selectedAttachment) ? 'min(1000px, 94vw)' : 'auto',
                maxWidth: '94vw',
                maxHeight: '92vh',
                background: '#fff',
                borderRadius: '16px',
                overflow: 'hidden',
                boxShadow: '0 20px 45px rgba(0,0,0,0.28)',
                display: 'flex',
                flexDirection: 'column'
              }}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div
                style={{
                  padding: '0.9rem 1rem',
                  borderBottom: '1px solid #e5e7eb',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '1rem',
                  background: '#f8fafc'
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.98rem', fontWeight: 800, color: '#0f172a' }}>
                    {selectedAttachment.name || 'Attachment Preview'}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>
                    {isImageAttachment(selectedAttachment) ? 'Image preview' : isPdfAttachment(selectedAttachment) ? 'PDF preview' : 'Attachment preview'}
                  </div>
                </div>
                <MotionButton
                  type="button"
                  onClick={closeAttachmentPreview}
                  style={{
                    border: '1px solid #cbd5e1',
                    background: '#fff',
                    borderRadius: 10,
                    padding: '0.45rem',
                    cursor: 'pointer',
                    color: '#475569'
                  }}
                  title="Close"
                >
                  <X size={18} />
                </MotionButton>
              </div>

              <div
                style={{
                  padding: '1rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: '#e2e8f0',
                  overflow: 'auto',
                  maxHeight: 'calc(92vh - 72px)'
                }}
              >
                {isImageAttachment(selectedAttachment) ? (
                  <img
                    src={selectedAttachment.dataUrl}
                    alt={selectedAttachment.name || 'Attachment preview'}
                    style={{
                      display: 'block',
                      maxWidth: 'min(90vw, 1100px)',
                      maxHeight: 'calc(92vh - 120px)',
                      width: 'auto',
                      height: 'auto',
                      objectFit: 'contain',
                      borderRadius: '12px',
                      background: '#fff',
                      boxShadow: '0 10px 30px rgba(15, 23, 42, 0.18)'
                    }}
                  />
                ) : isPdfAttachment(selectedAttachment) ? (
                  <iframe
                    src={selectedAttachment.dataUrl}
                    title={selectedAttachment.name || 'PDF preview'}
                    style={{
                      width: 'min(90vw, 980px)',
                      height: 'min(78vh, 900px)',
                      border: 'none',
                      borderRadius: '12px',
                      background: '#fff',
                      boxShadow: '0 10px 30px rgba(15, 23, 42, 0.18)'
                    }}
                  />
                ) : (
                  <div style={{ padding: '2rem', color: '#475569', fontWeight: 600, background: '#fff', borderRadius: '12px' }}>
                    Preview is not available for this attachment type.
                  </div>
                )}
              </div>
            </div>
          </div>
        </ActionMenuPortal>
      )}

      <CommonPDFViewer
        isOpen={pdfViewerOpen}
        onClose={() => setPdfViewerOpen(false)}
        pdfUrl={pdfBlobUrl}
        fileName={pdfFileName}
        title={pdfFileName}
        isLoading={pdfViewerLoading}
        error={pdfViewerError}
      />

    </div>
  );
}

export default PurchaseInvoice;
