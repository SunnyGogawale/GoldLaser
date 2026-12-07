import { useState, useEffect, useCallback, useRef } from 'react'
import { Save, RotateCcw, Trash2, Edit2, X, Search, Eye, MoreVertical, FileText, UploadCloud } from 'lucide-react'
import EmptyDataCard from '../../../components/EmptyDataCard'
import { LoadingSkeleton, SkeletonCardList, SkeletonShape, SkeletonTable } from '../../../components/SkeletonUI'
import { getAuthToken, getAuthValue } from '../../../utils/authStorage'
import { apiFetch as fetch } from '../../../utils/authStorage'
import { API_BASE_URL } from '../../../config/urls'
import { API_ENDPOINTS } from '../../../config/api-endpoints'
import { parseCsvData, normalizeCsvHeader } from '../../../utils/csvParser'
import { PAGINATION } from '../../../config/dimensions'
import { readJsonResponse, refreshCompanySettings } from '../../../utils/api'
import MotionButton from '../../../components/MotionButton'
import ActionMenuPortal from '../../../components/ActionMenuPortal'
import CommonPDFViewer from '../../../components/CommonPDFViewer'
import { getActionDropdownPosition } from '../../../utils/dropdownPosition'
import { handleApiError, showSuccessToast, showErrorToast } from '../../../utils/toast'
import { generateStatementPdfBlob } from '../../../utils/commonPdf'
import { useDebouncedValue, useLatestAbortController } from '../../../utils/useApiRequest'
import { ROLES } from '../../../constants/roles'
import CustomerMobile from '../../../../Mobile/src/pages/Customers/CustomerMobile'

const API_URL = `${API_BASE_URL}${API_ENDPOINTS.customers}`

const CUSTOM_FIELDS_API_URL = `${API_BASE_URL}${API_ENDPOINTS.customerCustomFields}`
const CSV_IMPORT_MAX_SIZE_BYTES = 5 * 1024 * 1024
const CUSTOMER_CSV_FIELDS = [
  { field: 'customerName', label: 'Customer Name', required: true, aliases: ['customer details'] },
  { field: 'companyName', label: 'Company Name', required: false, aliases: ['company name', 'customer details'] },
  { field: 'contactNumber', label: 'Contact Number', required: false, aliases: ['number'] },
  { field: 'alternateNumber', label: 'Alternate Number', required: false, aliases: ['alternate', 'number'] },
  { field: 'email', label: 'Email', required: false, aliases: ['email'] },
  { field: 'note', label: 'Note', required: false, aliases: ['note'] },
  { field: 'address', label: 'Address', required: false, aliases: ['address'] },
  { field: 'shippingAddress', label: 'Shipping Address', required: false, aliases: ['shipping address', 'address'] }
]

function Customer() {
  // Responsive state
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768)
  
  useEffect(() => { 
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768)
    }
    
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])
  
  // Customer form state
  const [customerForm, setCustomerForm] = useState({
    id: '',
    customerName: '',
    companyName: '',
    contactNumber: '',
    alternateNumber: '',
    email: '',
    address: '',
    shippingAddress: '',
    note: '',
    customFields: {}
  })
  // State for custom fields (array of { key, value })
  const [customFieldsArray, setCustomFieldsArray] = useState([])
  // State for add custom field popup
  const [addFieldPopupOpen, setAddFieldPopupOpen] = useState(false)
  const [newFieldName, setNewFieldName] = useState('')
  const [addToListTable, setAddToListTable] = useState(false)
  // State for edit custom field popup
  const [editFieldPopupOpen, setEditFieldPopupOpen] = useState(false)
  const [editingFieldIndex, setEditingFieldIndex] = useState(null)
  const [editingFieldOldName, setEditingFieldOldName] = useState('')
  const [editingFieldNewName, setEditingFieldNewName] = useState('')
  // State for custom columns in list table
  const [customColumns, setCustomColumns] = useState([])
  // State for all custom field names (permanent)
  const [customFieldNames, setCustomFieldNames] = useState([])
  // Loading state for custom fields
  const [customFieldsLoading, setCustomFieldsLoading] = useState(true)



  // Validation errors state
  const [errors, setErrors] = useState({});
  const [formSubmitted, setFormSubmitted] = useState(false);

  // Edit mode state
  const [editingCustomerId, setEditingCustomerId] = useState(null)
  const [formOpen, setFormOpen] = useState(false)
  const [csvImportOpen, setCsvImportOpen] = useState(false)
  const [csvImporting, setCsvImporting] = useState(false)
  const [csvImportError, setCsvImportError] = useState('')
  const [csvImportResult, setCsvImportResult] = useState(null)
  const [csvImportFileName, setCsvImportFileName] = useState('')
  const [csvHeaders, setCsvHeaders] = useState([])
  const [csvDataRows, setCsvDataRows] = useState([])
  const [csvFieldMapping, setCsvFieldMapping] = useState({})
  const csvImportInputRef = useRef(null)

  // Customers list state
  const [customers, setCustomers] = useState([])
  const [listLoading, setListLoading] = useState(true)
  const [loading, setLoading] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const [totalPages, setTotalPages] = useState(0)
  const [searchQuery, setSearchQuery] = useState('')
  const debouncedSearchQuery = useDebouncedValue(searchQuery)
  const [sortColumn, setSortColumn] = useState('')
  const [sortOrder, setSortOrder] = useState('asc')
  const customerListQueryRef = useRef({ searchQuery, sortColumn, sortOrder })
  useEffect(() => {
    customerListQueryRef.current = { searchQuery, sortColumn, sortOrder }
  }, [searchQuery, sortColumn, sortOrder])
  const startCustomerListRequest = useLatestAbortController()
  const isAdmin = (getAuthValue('userRole') || '').toLowerCase() === ROLES.admin
  const [infoOpen, setInfoOpen] = useState(false)
  const [infoCustomer, setInfoCustomer] = useState(null)
  const [infoLoading, setInfoLoading] = useState(false)
  const [infoNowMs, setInfoNowMs] = useState(0)
  const [openDropdownId, setOpenDropdownId] = useState(null)
  const [dropdownCustomer, setDropdownCustomer] = useState(null)
  const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0 })
  const [dropdownUp, setDropdownUp] = useState(false)
  const dropdownRef = useRef(null)
  const [deleteCustomer, setDeleteCustomer] = useState(null)
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [pdfViewerOpen, setPdfViewerOpen] = useState(false)
  const [pdfBlobUrl, setPdfBlobUrl] = useState(null)
  const [pdfFileName, setPdfFileName] = useState('customer_statement.pdf')
  const [pdfTitle, setPdfTitle] = useState('Customer Statement')

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (openDropdownId && dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setOpenDropdownId(null)
        setDropdownCustomer(null)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [openDropdownId])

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

  const formatMoney = (value) =>
    Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  // Function to fetch next customer id
  const fetchNextCustomerId = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/next-id`);
      const data = await readJsonResponse(response, 'Error fetching next customer id');
      setCustomerForm(prev => ({ ...prev, id: data.nextId }));
    } catch (err) {
      handleApiError(err, 'Error fetching next customer id');
    }
  }, []);

  const handleSort = (column) => {
    if (sortColumn === column) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortColumn(column);
      setSortOrder('asc');
    }
  };

  const fetchCustomers = useCallback(async (page = 1, search, column, order) => {
    const request = startCustomerListRequest()
    const query = customerListQueryRef.current
    const effectiveSearch = search ?? query.searchQuery
    const effectiveColumn = column ?? query.sortColumn
    const effectiveOrder = order ?? query.sortOrder
    if (effectiveSearch !== debouncedSearchQuery) return
    setListLoading(true);
    try {
      let url = `${API_URL}?page=${page}&limit=${PAGINATION.defaultPageSize}&search=${encodeURIComponent(effectiveSearch)}`
      if (effectiveColumn) {
        url += `&sortColumn=${encodeURIComponent(effectiveColumn)}&sortOrder=${encodeURIComponent(effectiveOrder)}`;
      }
      const response = await fetch(url, { signal: request.signal });
      const data = await readJsonResponse(response, 'Error fetching customers');
      if (request.signal.aborted) return
      setCustomers(data.customers || []);
      setTotalPages(data.totalPages || 0);
      setCurrentPage(page);
      return data
    } catch (err) {
      if (!request.signal.aborted) handleApiError(err, 'Error fetching customers');
    } finally {
      if (!request.signal.aborted) setListLoading(false);
    }
  }, [debouncedSearchQuery, startCustomerListRequest]);

  const fetchCustomFields = useCallback(async () => {
    try {
      const response = await fetch(CUSTOM_FIELDS_API_URL);
      const fields = await response.json();
      setCustomFieldNames(fields.map(f => f.fieldName));
      setCustomColumns(fields.filter(f => f.showInTable).map(f => f.fieldName));
      // Initialize custom fields array if form is open
      if (formOpen || editingCustomerId) {
        // Get existing custom fields from current state (using functional update to avoid dependency)
        setCustomFieldsArray(prevArray => {
          return fields.map(f => {
            // Try to find existing value from previous array, default to empty string
            const existingField = prevArray.find(item => item.key === f.fieldName);
            return {
              key: f.fieldName,
              value: existingField?.value || ''
            };
          });
        });
        // Also update customerForm.customFields using functional update
        setCustomerForm(prevForm => {
          const existingCustomFields = prevForm.customFields || {};
          const customFieldsObj = {};
          fields.forEach(f => {
            customFieldsObj[f.fieldName] = existingCustomFields[f.fieldName] || '';
          });
          return { ...prevForm, customFields: customFieldsObj };
        });
      }
    } catch (err) {
      handleApiError(err, 'Error fetching custom fields');
    } finally {
      setCustomFieldsLoading(false);
    }
  }, [formOpen, editingCustomerId]);

  // Fetch the customer list after search input settles; sorting remains immediate.
  useEffect(() => {
    if (searchQuery !== debouncedSearchQuery) return
    fetchCustomers(1, debouncedSearchQuery, sortColumn, sortOrder);
  }, [searchQuery, debouncedSearchQuery, sortColumn, sortOrder, fetchCustomers]);

  useEffect(() => {
    fetchNextCustomerId();
    fetchCustomFields();
  }, [fetchNextCustomerId, fetchCustomFields]);

  // Validation function
  const validateForm = () => {
    const newErrors = {};

    const fields = ['customerName', 'companyName', 'contactNumber', 'email', 'address'];
    fields.forEach(field => {
      const error = validateField(field, customerForm[field]);
      if (error) {
        newErrors[field] = error;
      }
    });

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  // Validate single field
  const validateField = (name, value) => {
    let error = '';

    switch (name) {
      case 'customerName':
        if (!value.trim()) {
          error = 'Please enter a customer name';
        } else if (value.trim().length < 2) {
          error = 'Customer name must be at least 2 characters';
        }
        break;
      case 'companyName':
        if (!value.trim()) {
          error = 'Please enter a company name';
        } else if (value.trim().length < 2) {
          error = 'Company name must be at least 2 characters';
        }
        break;
      case 'contactNumber':
        if (!value.trim()) {
          error = 'Please enter a contact number';
        } else {
          const phoneRegex = /^[0-9+\-\s()]{6,}$/;
          if (!phoneRegex.test(value.trim())) {
            error = 'Please enter a valid contact number';
          }
        }
        break;
      case 'email':
        if (!value.trim()) {
          error = 'Please enter an email address';
        } else {
          const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
          if (!emailRegex.test(value.trim())) {
            error = 'Please enter a valid email address';
          }
        }
        break;
      case 'address':
        if (!value.trim()) {
          error = 'Please enter an address';
        } else if (value.trim().length < 5) {
          error = 'Address must be at least 5 characters';
        }
        break;
    }

    return error;
  };

  // Customer form handlers
  // Handle adding a new custom field
  const addCustomField = () => {
    setAddFieldPopupOpen(true);
    setNewFieldName('');
    setAddToListTable(false);
  };

  // Handle saving new custom field
  const saveNewCustomField = async () => {
    if (!newFieldName.trim()) return;
    // Avoid duplicates
    if (customFieldNames.includes(newFieldName.trim())) {
      alert('This field name already exists!');
      return;
    }

    try {
      // Save to backend
      const token = getAuthToken();
      const response = await fetch(CUSTOM_FIELDS_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          fieldName: newFieldName.trim(),
          showInTable: addToListTable
        })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        throw new Error(errorData?.message || 'Error adding custom field');
      }

      // Refresh custom fields from backend
      await fetchCustomFields();
      // Refresh customer list
      await fetchCustomers();
      
      // Close popup
      setAddFieldPopupOpen(false);
    } catch (err) {
      handleApiError(err, 'Error adding custom field');
    }
  };

  // Handle removing a custom field
  const removeCustomField = async (index, fieldName) => {
    // Ask for confirmation before deleting
    if (!window.confirm(`Are you sure you want to delete the field "${fieldName}"?`)) {
      return;
    }

    try {
      // Delete from backend
      const token = getAuthToken();
      const response = await fetch(`${CUSTOM_FIELDS_API_URL}/${encodeURIComponent(fieldName)}`, {
        method: 'DELETE',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        }
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        throw new Error(errorData?.message || 'Error deleting custom field');
      }

      // Refresh custom fields from backend
      await fetchCustomFields();
      // Refresh customer list
      await fetchCustomers();
    } catch (err) {
      handleApiError(err, 'Error deleting custom field');
    }
  };

  // Handle renaming a custom field
  const renameCustomField = async () => {
    if (!editingFieldNewName.trim() || editingFieldNewName.trim() === editingFieldOldName) {
      setEditFieldPopupOpen(false);
      return;
    }

    // Check if new name already exists
    if (customFieldNames.includes(editingFieldNewName.trim()) && editingFieldNewName.trim() !== editingFieldOldName) {
      showErrorToast('This field name already exists!');
      return;
    }

    // Preserve existing value for the field being renamed
    const existingValue = customerForm.customFields?.[editingFieldOldName] || '';

    try {
      // Update in backend
      const token = getAuthToken();
      const response = await fetch(`${CUSTOM_FIELDS_API_URL}/${encodeURIComponent(editingFieldOldName)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          newFieldName: editingFieldNewName.trim()
        })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        throw new Error(errorData?.message || 'Error renaming custom field');
      }

      // First update customerForm to preserve the value under the new name
      const updatedCustomFields = { ...customerForm.customFields };
      if (editingFieldOldName in updatedCustomFields) {
        const value = updatedCustomFields[editingFieldOldName];
        delete updatedCustomFields[editingFieldOldName];
        updatedCustomFields[editingFieldNewName.trim()] = value;
      } else if (existingValue) {
        updatedCustomFields[editingFieldNewName.trim()] = existingValue;
      }
      setCustomerForm(prev => ({ ...prev, customFields: updatedCustomFields }));

      // Then refresh custom fields from backend
      await fetchCustomFields();
      // Refresh customer list
      await fetchCustomers();

      // Close popup
      setEditFieldPopupOpen(false);
    } catch (err) {
      handleApiError(err, 'Error renaming custom field');
    }
  };

  // Handle custom field input changes
  const handleCustomFieldChange = (index, field, value) => {
    const updated = [...customFieldsArray];
    updated[index][field] = value;
    setCustomFieldsArray(updated);
    // Update customerForm
    const customFieldsObj = {};
    updated.forEach(f => {
      if (f.key.trim()) {
        customFieldsObj[f.key.trim()] = f.value;
      }
    });
    setCustomerForm(prev => ({ ...prev, customFields: customFieldsObj }));
  };

  const handleCustomerInputChange = (e) => {
    const { name, value } = e.target;
    const updatedForm = {
      ...customerForm,
      [name]: value
    };
    setCustomerForm(updatedForm);
    
    // Real-time validation
    if (formSubmitted) {
      const error = validateField(name, value);
      setErrors(prev => {
        const newErrors = { ...prev };
        if (error) {
          newErrors[name] = error;
        } else {
          delete newErrors[name];
        }
        return newErrors;
      });
    }
  };

  const handleCustomerSubmit = async (e) => {
    e.preventDefault();
    setFormSubmitted(true);

    if (!validateForm()) {
      return;
    }
    setLoading(true);
    try {
      const token = getAuthToken()
      const payload = {
        ...customerForm,
        id: String(customerForm.id || '').trim(),
        customerName: String(customerForm.customerName || '').trim(),
        companyName: String(customerForm.companyName || '').trim(),
        contactNumber: String(customerForm.contactNumber || '').trim(),
        alternateNumber: String(customerForm.alternateNumber || '').trim(),
        email: String(customerForm.email || '').trim(),
        address: String(customerForm.address || '').trim(),
        shippingAddress: String(customerForm.shippingAddress || '').trim(),
        note: String(customerForm.note || '').trim()
      }

      if (!editingCustomerId && !payload.id) {
        const idResponse = await fetch(`${API_URL}/next-id`)
        const idData = await readJsonResponse(idResponse, 'Error fetching next customer id')
        const nextId = String(idData?.nextId || '').trim()
        if (nextId) {
          payload.id = nextId
          setCustomerForm(prev => ({ ...prev, id: nextId }))
        }
      }

      if (editingCustomerId) {
        // Update existing customer
        const response = await fetch(`${API_URL}/${editingCustomerId}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify(payload)
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => null);
          throw new Error(errorData?.message || 'Error updating customer');
        }

        setEditingCustomerId(null);
        showSuccessToast('Customer updated successfully!');
      } else {
        // Add new customer to list
        const response = await fetch(API_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify(payload)
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => null);
          throw new Error(errorData?.message || 'Error saving customer');
        }

        showSuccessToast('Customer added successfully!');
      }
      // Refresh customer list (go to first page after adding/updating)
      await fetchCustomers(1, searchQuery, sortColumn, sortOrder);
      // Reset custom fields array with permanent field names
      const initialCustomFieldsArray = customFieldNames.map(fieldName => ({
        key: fieldName,
        value: ''
      }))
      setCustomFieldsArray(initialCustomFieldsArray)
      // Initialize customFields in customerForm
      const initialCustomFields = {}
      customFieldNames.forEach(fieldName => {
        initialCustomFields[fieldName] = ''
      })
      // Reset form
      setCustomerForm({
        id: '',
        customerName: '',
        companyName: '',
        contactNumber: '',
        alternateNumber:  '',
        email: '',
        address: '',
        shippingAddress:  '',
        note: '',
        customFields: initialCustomFields
      });
      await fetchNextCustomerId();
      setErrors({});
      setFormSubmitted(false);
      setFormOpen(false)
    } catch (err) {
      handleApiError(err, 'Error saving customer');
    } finally {
      setLoading(false);
    }
  };

  const openCsvImportModal = () => {
    if (!isAdmin) return
    setCsvImportOpen(true)
    setCsvImportError('')
    setCsvImportResult(null)
    setCsvImportFileName('')
    setCsvHeaders([])
    setCsvDataRows([])
    setCsvFieldMapping({})
  }

  const closeCsvImportModal = () => {
    if (csvImporting) return
    setCsvImportOpen(false)
    setCsvImportError('')
    setCsvImportResult(null)
    setCsvImportFileName('')
    setCsvHeaders([])
    setCsvDataRows([])
    setCsvFieldMapping({})
    if (csvImportInputRef.current) csvImportInputRef.current.value = ''
  }

  const handleCsvFileSelection = async (event) => {
    const selectedFile = event.target.files?.[0]
    if (!selectedFile) return

    setCsvImportError('')
    setCsvImportResult(null)
    if (!selectedFile.name.toLowerCase().endsWith('.csv')) {
      setCsvImportError('Only .csv files are allowed.')
      setCsvImportFileName('')
      setCsvHeaders([])
      setCsvDataRows([])
      setCsvFieldMapping({})
      event.target.value = ''
      return
    }

    if (selectedFile.size > CSV_IMPORT_MAX_SIZE_BYTES) {
      setCsvImportError('CSV file must be 5 MB or smaller.')
      setCsvImportFileName('')
      setCsvHeaders([])
      setCsvDataRows([])
      setCsvFieldMapping({})
      event.target.value = ''
      return
    }

    try {
      setCsvImporting(true)
      const parsedData = parseCsvData(await selectedFile.text())
      if (!parsedData.headers.length || !parsedData.dataRows.length) {
        throw new Error('The selected file must include a header row and at least one customer.')
      }

      const suggestedMapping = Object.fromEntries(
        CUSTOMER_CSV_FIELDS.map(({ field, aliases }) => {
          const matchingColumnIndex = aliases
            .map((alias) => parsedData.headers.findIndex((header) => normalizeCsvHeader(header) === normalizeCsvHeader(alias)))
            .find((columnIndex) => columnIndex >= 0)
          return [field, matchingColumnIndex >= 0 ? String(matchingColumnIndex) : '']
        })
      )
      setCsvImportFileName(selectedFile.name)
      setCsvHeaders(parsedData.headers)
      setCsvDataRows(parsedData.dataRows)
      setCsvFieldMapping(suggestedMapping)
    } catch (error) {
      setCsvImportError(error.message || 'Unable to read the selected CSV file.')
      setCsvImportFileName('')
      setCsvHeaders([])
      setCsvDataRows([])
      setCsvFieldMapping({})
      event.target.value = ''
    } finally {
      setCsvImporting(false)
    }
  }

  const handleCsvImportSubmit = async () => {
    if (!isAdmin) return
    if (!csvDataRows.length) {
      setCsvImportError('Please choose a CSV file first.')
      return
    }

    const mappedFields = CUSTOMER_CSV_FIELDS
      .filter(({ field }) => csvFieldMapping[field] !== undefined && csvFieldMapping[field] !== '')
      .map(({ field }) => [field, Number(csvFieldMapping[field])])
    if (!csvMappingIsValid) {
      setCsvImportError('Map Customer Name to a CSV column before importing.')
      return
    }

    const headersByField = Object.fromEntries(mappedFields)
    const customFieldIndexes = customFieldNames
      .map((fieldName) => ({
        fieldName,
        index: csvHeaders.findIndex((header) => normalizeCsvHeader(header) === normalizeCsvHeader(fieldName))
      }))
      .filter(({ index }) => index >= 0)

    setCsvImporting(true)
    setCsvImportError('')
    const result = { totalRows: csvDataRows.length, imported: 0, failedRows: [] }
    try {
      for (let index = 0; index < csvDataRows.length; index += 1) {
        const row = csvDataRows[index]
        const customer = Object.fromEntries(
          Object.entries(headersByField)
            .filter(([, columnIndex]) => columnIndex >= 0)
            .map(([field, columnIndex]) => [field, String(row[columnIndex] ?? '')])
        )
        customer.customFields = Object.fromEntries(
          customFieldIndexes.map(({ fieldName, index: columnIndex }) => [fieldName, String(row[columnIndex] ?? '')])
        )

        if (!customer.customerName.trim()) {
          result.failedRows.push({ rowNumber: index + 2, reason: 'Customer Name is blank.' })
          continue
        }

        try {
          const response = await fetch(`${API_URL}/csv-import`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(customer)
          })
          await readJsonResponse(response, 'Error importing customer')
          result.imported += 1
        } catch (error) {
          result.failedRows.push({ rowNumber: index + 2, reason: error.message || 'Unable to import this customer.' })
        }
      }

      setCsvImportResult(result)
      const summary = `CSV rows: ${result.totalRows}; imported: ${result.imported}; failed: ${result.failedRows.length}.`
      if (result.failedRows.length > 0) showErrorToast(summary)
      else showSuccessToast(summary)
      if (result.imported > 0) await fetchCustomers(1, searchQuery, sortColumn, sortOrder)
    } catch (error) {
      setCsvImportError(error.message || 'Unable to import the CSV file.')
    } finally {
      setCsvImporting(false)
    }
  }

  const mappedCsvColumnIndexes = CUSTOMER_CSV_FIELDS
    .filter(({ field }) => csvFieldMapping[field] !== undefined && csvFieldMapping[field] !== '')
    .map(({ field }) => Number(csvFieldMapping[field]))
  const csvMappingIsValid = CUSTOMER_CSV_FIELDS
    .filter(({ required }) => required)
    .every(({ field }) => csvFieldMapping[field] !== undefined && csvFieldMapping[field] !== '') &&
    mappedCsvColumnIndexes.every((columnIndex) => Number.isInteger(columnIndex) && columnIndex >= 0 && columnIndex < csvHeaders.length)
  const customerNameColumnIndex = Number(csvFieldMapping.customerName)
  const blankCustomerNameRows = csvMappingIsValid
    ? csvDataRows.reduce((rowIndexes, row, index) => {
      if (!String(row[customerNameColumnIndex] ?? '').trim()) rowIndexes.push(index)
      return rowIndexes
    }, [])
    : []

  const openCreateCustomer = async () => {
    if (loading) return
    setEditingCustomerId(null)
    // Initialize custom fields array with all permanent custom field names
    const initialCustomFieldsArray = customFieldNames.map(fieldName => ({
      key: fieldName,
      value: ''
    }))
    setCustomFieldsArray(initialCustomFieldsArray)
    // Initialize customFields in customerForm
    const initialCustomFields = {}
    customFieldNames.forEach(fieldName => {
      initialCustomFields[fieldName] = ''
    })
    setCustomerForm({
      id: '',
      customerName: '',
      companyName: '',
      contactNumber: '',
      alternateNumber:'',
      email: '',
      address: '',
      shippingAddress:'',
      note: '',
      customFields: initialCustomFields
    })
    await fetchNextCustomerId()
    setErrors({})
    setFormSubmitted(false)
    setFormOpen(true)
  }

  const handleEditCustomer = async (customer) => {
    try {
      // Fetch full customer details to ensure we have all customFields
      const token = getAuthToken()
      const response = await fetch(`${API_URL}/${customer._id}`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        }
      })
      if (!response.ok) throw new Error('Failed to fetch customer details')
      const fullCustomer = await response.json()

      // Convert customer's customFields to array, and add any missing permanent fields
      const customerCustomFields = fullCustomer.customFields || {}
      const customArray = customFieldNames.map(fieldName => ({
        key: fieldName,
        value: customerCustomFields[fieldName] || ''
      }))
      setCustomFieldsArray(customArray)
      // Build customFields object with all permanent fields
      const customFields = {}
      customFieldNames.forEach(fieldName => {
        customFields[fieldName] = customerCustomFields[fieldName] || ''
      })
      setCustomerForm({
        id: fullCustomer.id,
        customerName: fullCustomer.customerName || '',
        companyName: fullCustomer.companyName || '',
        contactNumber: fullCustomer.contactNumber,
        alternateNumber: fullCustomer.alternateNumber || '',
        email: fullCustomer.email,
        address: fullCustomer.address,
        shippingAddress: fullCustomer.shippingAddress || '',
        note: fullCustomer.note,
        customFields
      })
      setEditingCustomerId(fullCustomer._id)
      setErrors({})
      setFormSubmitted(false)
      setFormOpen(true)
    } catch (err) {
      handleApiError(err, 'Failed to load customer details')
    }
  };

  const closeCustomerForm = () => {
    if (loading) return
    setFormOpen(false)
  }

  const handleDeleteCustomer = async (customer, scope) => {
    if (!isAdmin) {
      showErrorToast('Only admin can delete.')
      return
    }
    if (deleteLoading) return

    const customerName = customer.customerName || customer.companyName || 'this customer'
    const confirmationMessages = {
      full: `Delete ${customerName} and all associated invoices, payments, and customer data? This cannot be undone.`,
      invoices: `Delete all invoices for ${customerName}? Customer details and payment records will be retained.`,
      payments: `Delete all payments for ${customerName}? Customer details and invoice records will be retained.`
    }
    if (!window.confirm(confirmationMessages[scope])) return

    setDeleteLoading(true)
    try {
        const token = getAuthToken()
        const response = await fetch(`${API_URL}/${customer._id}/${scope}`, {
          method: 'DELETE',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined
        });
        if (!response.ok) {
          const errorData = await response.json().catch(() => null);
          throw new Error(errorData?.message || 'Error deleting customer');
        }
        const refreshedCustomers = await fetchCustomers(currentPage)
        if (scope === 'full' && currentPage > 1 && refreshedCustomers?.customers?.length === 0) {
          await fetchCustomers(currentPage - 1)
        }
        setDeleteCustomer(null)
        showSuccessToast(scope === 'full' ? 'Customer deleted successfully!' : 'Customer records deleted successfully!')
      } catch (err) {
        handleApiError(err, 'Error deleting customer records')
      } finally {
        setDeleteLoading(false)
      }
  };

  const openInfo = async (customer) => {
    setInfoOpen(true)
    setInfoCustomer(customer || null)
    const id = customer?._id
    if (!id) return
    setInfoLoading(true)
    setInfoNowMs(Date.now())
    try {
      const token = getAuthToken()
      const response = await fetch(`${API_URL}/${id}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined
      })
      const data = await readJsonResponse(response, 'Error fetching customer info')
      setInfoCustomer(data || null)
    } catch (err) {
      handleApiError(err, 'Error fetching customer info')
    } finally {
      setInfoLoading(false)
    }
  }

  const closeInfo = () => {
    setInfoOpen(false)
    setInfoCustomer(null)
  }

  const fetchJsonWithAuth = async (url, fallbackMessage) => {
    const token = getAuthToken()
    const response = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined
    })
    return readJsonResponse(response, fallbackMessage)
  }

  const buildStatementPayload = (customerRecord, invoiceRows, paymentRows) => {
    const customerId = String(customerRecord?._id || '')

    const invoices = (invoiceRows || []).filter((invoice) => {
      const clientId = String(invoice?.clientId?._id || invoice?.clientId || '')
      const legacyCustomerId = String(invoice?.customerId?._id || invoice?.customerId || '')
      return (
        legacyCustomerId === customerId ||
        (clientId === customerId && String(invoice?.clientType || 'Customer') === 'Customer')
      )
    })

    const payments = (paymentRows || []).filter((payment) => {
      const clientId = String(payment?.clientId?._id || payment?.clientId || '')
      const legacyCustomerId = String(payment?.customerId?._id || payment?.customerId || '')
      return (
        legacyCustomerId === customerId ||
        (clientId === customerId && String(payment?.clientType || 'Customer') === 'Customer')
      )
    })

    const statementRows = [
      ...invoices.map((invoice) => ({
        date: invoice.invoiceDate || invoice.createdAt,
        createdAt: invoice.createdAt || invoice.invoiceDate,
        transactionNo: invoice.invoiceNumber || '-',
        transactionType: 'Sales Invoice',
        description: String(invoice.transactionDescription || '').trim(),
        debit: Number(invoice.totalAmount) || 0,
        credit: 0
      })),
      ...payments.map((payment) => ({
        date: payment.paymentDate || payment.createdAt,
        createdAt: payment.createdAt || payment.paymentDate,
        transactionNo: payment.paymentNumber || '-',
        transactionType: 'Sales Payment',
        description: String(payment.description || '').trim(),
        debit: 0,
        credit: Number(payment.amount) || 0,
        balanceCredit: payment.excludeFromOutstanding || String(payment.paymentNumber || '').toUpperCase().includes('NAP')
          ? 0
          : Number(payment.amount) || 0
      }))
    ].sort((a, b) => {
      const dateDiff = new Date(a.date).getTime() - new Date(b.date).getTime()
      if (dateDiff !== 0) return dateDiff
      const typeDiff = (a.credit > 0 ? 1 : 0) - (b.credit > 0 ? 1 : 0)
      if (typeDiff !== 0) return typeDiff
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    })

    let runningBalance = 0
    const transactions = statementRows.map((row) => {
      runningBalance += row.debit - (row.balanceCredit ?? row.credit)
      return {
        date: row.date,
        transactionNo: row.transactionNo,
        transactionType: row.transactionType,
        description: row.description,
        debit: row.debit,
        credit: row.credit,
        balance: runningBalance
      }
    })

    const totalInvoice = invoices.reduce((sum, invoice) => sum + (Number(invoice.totalAmount) || 0), 0)
    const totalPayment = payments.reduce((sum, payment) => {
      if (payment.excludeFromOutstanding || String(payment.paymentNumber || '').toUpperCase().includes('NAP')) return sum
      return sum + (Number(payment.amount) || 0)
    }, 0)
    const openingBalance = 0
    const closingBalance = openingBalance + totalInvoice - totalPayment

    return {
      customer: customerRecord,
      summary: {
        openingBalance,
        totalInvoice,
        totalPayment,
        closingBalance
      },
      transactions
    }
  }

  const buildCustomerStatementFallback = async (customer) => {
    const [customerRecord, invoiceData, paymentData] = await Promise.all([
      fetchJsonWithAuth(`${API_URL}/${customer._id}`, 'Error fetching customer details'),
      fetchJsonWithAuth(`${API_BASE_URL}${API_ENDPOINTS.invoices}?limit=1000`, 'Error fetching invoices'),
      fetchJsonWithAuth(`${API_BASE_URL}${API_ENDPOINTS.payments}?limit=1000`, 'Error fetching payments')
    ])

    return buildStatementPayload(
      customerRecord || customer,
      invoiceData?.invoices || [],
      paymentData?.payments || []
    )
  }

  const generateCustomerStatementPdf = async (customer) => {
    const id = customer?._id
    if (!id) return

    try {
      let data
      try {
        data = await fetchJsonWithAuth(`${API_URL}/${id}/statement`, 'Error fetching customer statement')
      } catch (statementErr) {
        console.warn('Falling back to local customer statement builder:', statementErr)
        data = await buildCustomerStatementFallback(customer)
      }

      const statementCustomer = data?.customer || customer
      const summary = data?.summary || {}
      const transactions = Array.isArray(data?.transactions) ? data.transactions : []
      const companySettings = await refreshCompanySettings(API_BASE_URL)

      const generatedPdf = await generateStatementPdfBlob({
        entityType: 'customer',
        record: statementCustomer,
        summary,
        transactions,
        companySettings
      })

      if (pdfBlobUrl) URL.revokeObjectURL(pdfBlobUrl)
      const url = URL.createObjectURL(generatedPdf.blob)
      setPdfBlobUrl(url)
      setPdfFileName(generatedPdf.fileName)
      setPdfTitle(generatedPdf.title)
      setPdfViewerOpen(true)
    } catch (err) {
      handleApiError(err, 'Failed to generate customer statement PDF')
    }
  }

  const handleMobileCustomerActions = (customer, event) => {
    event.stopPropagation()
    if (openDropdownId === customer._id) {
      setOpenDropdownId(null)
      setDropdownCustomer(null)
      return
    }

    const rect = event.currentTarget.getBoundingClientRect()
    const { top, left, shouldOpenUp } = getActionDropdownPosition({
      rect,
      dropdownHeight: isAdmin ? 160 : 120
    })
    setDropdownPosition({ top, left })
    setDropdownUp(shouldOpenUp)
    setDropdownCustomer(customer)
    setOpenDropdownId(customer._id)
  }

  return (
    <div className="dashboard-content customer-page-content" style={{ padding: '1rem' }}>
      <div className="customer-desktop-add" style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 0, gap: '0.75rem', flexWrap: 'wrap' }}>
        {isAdmin && (
          <MotionButton
            type="button"
            onClick={openCsvImportModal}
            disabled={loading || csvImporting}
            style={{
              padding: '0.5rem 1rem',
              background: 'var(--bg-main)',
              color: 'var(--text-header)',
              border: '1px solid var(--border)',
              borderRadius: '8px',
              fontSize: '0.9375rem',
              fontWeight: 700,
              cursor: loading || csvImporting ? 'not-allowed' : 'pointer',
              opacity: loading || csvImporting ? 0.7 : 1
            }}
          >
            Upload CSV
          </MotionButton>
        )}
        <MotionButton
          type="button"
          onClick={openCreateCustomer}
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
          Add Customer
        </MotionButton>
      </div>

      {isAdmin && csvImportOpen && (
        <ActionMenuPortal>
          <div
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
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) closeCsvImportModal()
            }}
          >
            <div className="card" style={{ width: 'min(720px, 96vw)', maxHeight: '88vh', overflow: 'auto', padding: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.75rem' }}>
                <h2 style={{ margin: 0, color: 'var(--text-header)', fontSize: '1.2rem' }}>Upload Customers CSV</h2>
                <MotionButton
                  type="button"
                  onClick={closeCsvImportModal}
                  disabled={csvImporting}
                  aria-label="Close CSV import"
                  style={{
                    padding: '0.4rem 0.75rem',
                    background: 'var(--bg-main)',
                    color: 'var(--text-header)',
                    border: '1px solid var(--border)',
                    borderRadius: '8px',
                    cursor: csvImporting ? 'not-allowed' : 'pointer'
                  }}
                >
                  <X size={16} />
                </MotionButton>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div style={{ border: '1px solid var(--border)', borderRadius: '12px', padding: '1rem', background: 'var(--bg-main)' }}>
                  <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-header)', marginBottom: '0.45rem' }}>
                    Choose a CSV file (5 MB maximum)
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
                    Map Customer Name to a CSV column. All other fields are optional; customer IDs are generated automatically.
                  </div>
                  <input
                    ref={csvImportInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleCsvFileSelection}
                    style={{ display: 'none' }}
                  />
                  <MotionButton
                    type="button"
                    onClick={() => csvImportInputRef.current?.click()}
                    disabled={csvImporting || Boolean(csvImportResult)}
                    style={{
                      padding: '0.6rem 1rem',
                      background: 'var(--primary)',
                      color: 'white',
                      border: 'none',
                      borderRadius: '8px',
                      fontWeight: 700,
                      cursor: csvImporting || csvImportResult ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      opacity: csvImporting || csvImportResult ? 0.7 : 1
                    }}
                  >
                    <UploadCloud size={16} />
                    Choose CSV File
                  </MotionButton>
                  <div style={{ marginTop: '0.75rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {csvImportFileName ? `Selected file: ${csvImportFileName} (${csvDataRows.length} customer row(s))` : 'No file selected yet.'}
                  </div>
                  {csvImportError && (
                    <div role="alert" style={{ marginTop: '0.5rem', color: 'var(--danger)', fontSize: '0.8rem', fontWeight: 600 }}>
                      {csvImportError}
                    </div>
                  )}
                  {csvImportResult && (
                    <div role="status" style={{ marginTop: '0.6rem', padding: '0.7rem', border: '1px solid var(--border)', borderRadius: 8, fontSize: '0.82rem' }}>
                      <div>Total CSV records: {csvImportResult.totalRows} · Successfully imported: {csvImportResult.imported} · Failed or skipped: {csvImportResult.failedRows.length}</div>
                      {csvImportResult.failedRows.length > 0 && (
                        <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.2rem', color: 'var(--danger)' }}>
                          {csvImportResult.failedRows.map(({ rowNumber, reason }) => <li key={`${rowNumber}-${reason}`}>Row {rowNumber}: {reason}</li>)}
                        </ul>
                      )}
                    </div>
                  )}
                </div>

                {csvHeaders.length > 0 && (
                  <div style={{ border: '1px solid var(--border)', borderRadius: '10px', padding: '1rem' }}>
                    <h3 style={{ margin: '0 0 0.75rem', color: 'var(--text-header)', fontSize: '1rem' }}>Column Mapping</h3>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
                      {CUSTOMER_CSV_FIELDS.map(({ field, label, required }) => (
                        <label key={field} style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', color: 'var(--text-main)', fontSize: '0.85rem', fontWeight: 600 }}>
                          <span>{label}{required ? ' *' : ''}</span>
                          <select
                            value={csvFieldMapping[field] ?? ''}
                            onChange={(event) => {
                              setCsvFieldMapping((current) => ({ ...current, [field]: event.target.value }))
                              setCsvImportError('')
                            }}
                            disabled={csvImporting || Boolean(csvImportResult)}
                            aria-label={`CSV column for ${label}${required ? ' (required)' : ''}`}
                            style={{ padding: '0.55rem 0.65rem', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--bg-main)', color: 'var(--text-main)', font: 'inherit' }}
                          >
                            <option value="">Not Mapped</option>
                            {csvHeaders.map((header, columnIndex) => {
                              const columnValue = String(columnIndex)
                              return (
                                <option key={`mapping-${columnIndex}`} value={columnValue}>
                                  {header || `Column ${columnIndex + 1}`} (Column {columnIndex + 1})
                                </option>
                              )
                            })}
                          </select>
                        </label>
                      ))}
                    </div>
                    <div style={{ marginTop: '0.65rem', color: csvMappingIsValid ? 'var(--text-muted)' : 'var(--danger)', fontSize: '0.8rem' }}>
                      Customer Name is required. CSV columns can be mapped to more than one field.
                    </div>
                  </div>
                )}

                {csvHeaders.length > 0 && (
                  <div style={{ border: '1px solid var(--border)', borderRadius: '10px', overflow: 'hidden' }}>
                    <div style={{ padding: '0.75rem 0.9rem', background: 'var(--bg-main)', fontWeight: 700, color: 'var(--text-header)' }}>
                      Data Preview ({csvDataRows.length} records)
                    </div>
                    {csvMappingIsValid && blankCustomerNameRows.length > 0 && (
                      <div role="status" style={{ padding: '0.65rem 0.9rem', color: 'var(--danger)', background: 'rgba(220, 38, 38, 0.08)', fontSize: '0.82rem' }}>
                        {blankCustomerNameRows.length} record(s) with a blank Customer Name are highlighted and will be skipped.
                      </div>
                    )}
                    <div style={{ overflowX: 'auto', maxHeight: '22rem', overflowY: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                        <thead>
                          <tr style={{ position: 'sticky', top: 0, background: 'var(--bg-main)', zIndex: 1 }}>
                            <th style={{ padding: '0.45rem 0.6rem', borderBottom: '1px solid var(--border)', textAlign: 'left', whiteSpace: 'nowrap' }}>CSV Row</th>
                            {CUSTOMER_CSV_FIELDS.map(({ field, label }) => (
                              <th key={`csv-header-${field}`} style={{ padding: '0.45rem 0.6rem', borderBottom: '1px solid var(--border)', textAlign: 'left', whiteSpace: 'nowrap' }}>
                                {label}{csvFieldMapping[field] !== undefined && csvFieldMapping[field] !== '' ? ` · ${csvHeaders[Number(csvFieldMapping[field])] || `Column ${Number(csvFieldMapping[field]) + 1}`}` : ''}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {csvDataRows.map((row, rowIndex) => {
                            const isBlankCustomerName = csvMappingIsValid && !String(row[customerNameColumnIndex] ?? '').trim()
                            return (
                              <tr
                                key={`csv-row-${rowIndex}`}
                                aria-label={isBlankCustomerName ? `CSV row ${rowIndex + 2} skipped: Customer Name is blank` : `CSV row ${rowIndex + 2}`}
                                style={{
                                  borderTop: '1px solid var(--border)',
                                  background: isBlankCustomerName ? 'rgba(220, 38, 38, 0.1)' : 'transparent',
                                  color: isBlankCustomerName ? 'var(--danger)' : 'var(--text-main)'
                                }}
                              >
                                <td style={{ padding: '0.45rem 0.6rem', whiteSpace: 'nowrap' }}>
                                  {rowIndex + 2}{isBlankCustomerName ? ' · Name required' : ''}
                                </td>
                                {CUSTOMER_CSV_FIELDS.map(({ field }) => {
                                  const columnIndex = Number(csvFieldMapping[field])
                                  const isMapped = csvFieldMapping[field] !== undefined && csvFieldMapping[field] !== ''
                                  return (
                                    <td key={`csv-cell-${rowIndex}-${field}`} style={{ padding: '0.45rem 0.6rem', whiteSpace: 'pre-wrap' }}>
                                      {isMapped ? String(row[columnIndex] ?? '') : ''}
                                    </td>
                                  )
                                })}
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1rem' }}>
                <MotionButton
                  type="button"
                  onClick={closeCsvImportModal}
                  disabled={csvImporting}
                  style={{
                    padding: '0.55rem 1rem',
                    background: 'var(--bg-main)',
                    color: 'var(--text-header)',
                    border: '1px solid var(--border)',
                    borderRadius: '8px',
                    fontWeight: 700,
                    cursor: csvImporting ? 'not-allowed' : 'pointer'
                  }}
                >
                  Cancel
                </MotionButton>
                <MotionButton
                  type="button"
                  onClick={handleCsvImportSubmit}
                  disabled={csvImporting || !csvImportFileName || !csvMappingIsValid || Boolean(csvImportResult)}
                  style={{
                    padding: '0.55rem 1rem',
                    background: 'var(--primary)',
                    color: 'white',
                    border: 'none',
                    borderRadius: '8px',
                    fontWeight: 700,
                    cursor: csvImporting || !csvImportFileName || !csvMappingIsValid || csvImportResult ? 'not-allowed' : 'pointer',
                    opacity: csvImporting || !csvImportFileName || !csvMappingIsValid || csvImportResult ? 0.7 : 1
                  }}
                >
                  {csvImporting ? 'Importing...' : csvImportResult ? 'Import complete' : 'Import Customers'}
                </MotionButton>
              </div>
            </div>
          </div>
        </ActionMenuPortal>
      )}

      {isMobile && (
        <CustomerMobile
          customers={customers}
          customColumns={customColumns}
          formatMoney={formatMoney}
          loading={listLoading}
          loadingDisabled={loading}
          currentPage={currentPage}
          totalPages={totalPages}
          onAddCustomer={openCreateCustomer}
          onActions={handleMobileCustomerActions}
          onPageChange={(page) => fetchCustomers(page, searchQuery)}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
        />
      )}

      {formOpen && (
        <ActionMenuPortal>
          <div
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
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) closeCustomerForm()
            }}
        >
          <div
            className="card"
            style={{
              width: 'min(980px, 96vw)',
              maxHeight: '88vh',
              overflow: 'auto',
              padding: '1.5rem'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '1rem', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, color: 'var(--text-header)' }}>
                {editingCustomerId ? 'Edit Customer' : 'Add New Customer'}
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
                  Customer ID : {customerForm.id || 'xxxx'}
                </div>
                <MotionButton
                  type="button"
                  onClick={closeCustomerForm}
                  disabled={loading}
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
            <form onSubmit={handleCustomerSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 280px' }}>
                  <label style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', fontWeight: 700, color: 'var(--text-header)', fontSize: '0.9375rem' }}>
                    <span>Customer Name <span style={{ color: 'var(--danger)' }}>*</span></span>
                  </label>
                  <input
                    type="text"
                    name="customerName"
                    value={customerForm.customerName}
                    onChange={handleCustomerInputChange}
                    disabled={loading}
                    autoComplete="name"
                    style={{
                      width: '100%',
                      padding: '0.75rem 1rem',
                      border: `2px solid ${errors.customerName ? '#ef4444' : 'var(--border)'}`,
                      borderRadius: '12px',
                      fontSize: '0.9375rem',
                      background: 'var(--bg-card)',
                      color: 'var(--text-header)',
                      transition: 'all 0.2s ease',
                      opacity: loading ? 0.7 : 1,
                      outline: 'none',
                      boxShadow: errors.customerName ? '0 0 0 3px rgba(239, 68, 68, 0.1)' : 'none'
                    }}
                    placeholder="Enter customer name"
                  />
                  {formSubmitted && errors.customerName && (
                    <p style={{
                      color: '#ef4444',
                      fontSize: '0.875rem',
                      marginTop: '0.5rem',
                      fontWeight: 500,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.25rem'
                    }}>
                      {errors.customerName}
                    </p>
                  )}
                </div>

                <div style={{ flex: '1 1 280px' }}>
                  <label style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', fontWeight: 700, color: 'var(--text-header)', fontSize: '0.9375rem' }}>
                    <span>Company Name <span style={{ color: 'var(--danger)' }}>*</span></span>
                    {/* <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 500 }}>Optional</span> */}
                  </label>
                  <input
                    type="text"
                    name="companyName"
                    value={customerForm.companyName}
                    onChange={handleCustomerInputChange}
                    disabled={loading}
                    autoComplete="organization"
                    style={{
                      width: '100%',
                      padding: '0.75rem 1rem',
                      border: `2px solid ${errors.companyName ? '#ef4444' : 'var(--border)'}`,
                      borderRadius: '12px',
                      fontSize: '0.9375rem',
                      background: 'var(--bg-card)',
                      color: 'var(--text-header)',
                      transition: 'all 0.2s ease',
                      opacity: loading ? 0.7 : 1,
                      outline: 'none',
                      boxShadow: errors.companyName ? '0 0 0 3px rgba(239, 68, 68, 0.1)' : 'none'
                    }}
                    placeholder="Enter company name"
                  />
                  {formSubmitted && errors.companyName && (
                    <p style={{
                      color: '#ef4444',
                      fontSize: '0.875rem',
                      marginTop: '0.5rem',
                      fontWeight: 500,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.25rem'
                    }}>
                      {errors.companyName}
                    </p>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 280px' }}>
                  <label style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', fontWeight: 700, color: 'var(--text-header)', fontSize: '0.9375rem' }}>
                    <span>Contact Number <span style={{ color: 'var(--danger)' }}>*</span></span>
                  </label>
                  <input
                    type="tel"
                    name="contactNumber"
                    value={customerForm.contactNumber}
                    onChange={handleCustomerInputChange}
                    disabled={loading}
                    inputMode="tel"
                    autoComplete="tel"
                    style={{
                      width: '100%',
                      padding: '0.75rem 1rem',
                      border: `2px solid ${errors.contactNumber ? '#ef4444' : 'var(--border)'}`,
                      borderRadius: '12px',
                      fontSize: '0.9375rem',
                      background: 'var(--bg-card)',
                      color: 'var(--text-header)',
                      transition: 'all 0.2s ease',
                      opacity: loading ? 0.7 : 1,
                      outline: 'none',
                      boxShadow: errors.contactNumber ? '0 0 0 3px rgba(239, 68, 68, 0.1)' : 'none'
                    }}
                    placeholder="Enter contact number"
                  />
                  {formSubmitted && errors.contactNumber && (
                    <p style={{
                      color: '#ef4444',
                      fontSize: '0.875rem',
                      marginTop: '0.5rem',
                      fontWeight: 500,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.25rem'
                    }}>
                      {errors.contactNumber}
                    </p>
                  )}
                </div>


                <div style={{ flex: '1 1 280px' }}>
                  <label style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', fontWeight: 700, color: 'var(--text-header)', fontSize: '0.9375rem' }}>
                    <span>Alternate Number</span>
                  </label>
                  <input
                    type="tel"
                    name="alternateNumber"
                    value={customerForm.alternateNumber}
                    onChange={handleCustomerInputChange}
                    disabled={loading}
                    inputMode="tel"
                    autoComplete="tel"
                    style={{
                      width: '100%',
                      padding: '0.75rem 1rem',
                      border: `2px solid ${errors.alternateNumber ? '#ef4444' : 'var(--border)'}`,
                      borderRadius: '12px',
                      fontSize: '0.9375rem',
                      background: 'var(--bg-card)',
                      color: 'var(--text-header)',
                      transition: 'all 0.2s ease',
                      opacity: loading ? 0.7 : 1,
                      outline: 'none',
                      boxShadow: errors.alternateNumber ? '0 0 0 3px rgba(239, 68, 68, 0.1)' : 'none'
                    }}
                    placeholder="Enter alternate number"
                  />
                  {formSubmitted && errors.alternateNumber && (
                    <p style={{
                      color: '#ef4444',
                      fontSize: '0.875rem',
                      marginTop: '0.5rem',
                      fontWeight: 500,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.25rem'
                    }}>
                      {errors.alternateNumber}
                    </p>
                  )}
                </div>

                

              </div>

              <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
                
                
                <div style={{ flex: '1 1 280px' }}>
                  <label style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', fontWeight: 700, color: 'var(--text-header)', fontSize: '0.9375rem' }}>
                    <span>Email <span style={{ color: 'var(--danger)' }}>*</span></span>
                  </label>
                  <input
                    type="email"
                    name="email"
                    value={customerForm.email}
                    onChange={handleCustomerInputChange}
                    disabled={loading}
                    autoComplete="email"
                    style={{
                      width: '100%',
                      padding: '0.75rem 1rem',
                      border: `2px solid ${errors.email ? '#ef4444' : 'var(--border)'}`,
                      borderRadius: '12px',
                      fontSize: '0.9375rem',
                      background: 'var(--bg-card)',
                      color: 'var(--text-header)',
                      transition: 'all 0.2s ease',
                      opacity: loading ? 0.7 : 1,
                      outline: 'none',
                      boxShadow: errors.email ? '0 0 0 3px rgba(239, 68, 68, 0.1)' : 'none'
                    }}
                    placeholder="Enter email address"
                  />
                  {formSubmitted && errors.email && (
                    <p style={{
                      color: '#ef4444',
                      fontSize: '0.875rem',
                      marginTop: '0.5rem',
                      fontWeight: 500,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.25rem'
                    }}>
                      {errors.email}
                    </p>
                  )}
                </div>

                <div style={{ flex: '1 1 280px' }}>
                  <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 700, color: 'var(--text-header)', fontSize: '0.9375rem' }}>
                    Note
                  </label>
                  <input
                    name="note"
                    value={customerForm.note}
                    onChange={handleCustomerInputChange}
                    rows={3}
                    disabled={loading}
                    style={{
                      width: '100%',
                      padding: '0.75rem 1rem',
                      border: '1px solid var(--border)',
                      borderRadius: '8px',
                      fontSize: '0.9375rem',
                      background: 'var(--bg-card)',
                      color: 'var(--text-header)',
                      transition: 'all 0.2s',
                      resize: 'vertical',
                      opacity: loading ? 0.7 : 1
                    }}
                    placeholder="Add any notes"
                  ></input>
                </div>
              </div>

              

              <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>

                <div style={{ flex: '1 1 280px' }}>
                  <label style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', fontWeight: 700, color: 'var(--text-header)', fontSize: '0.9375rem' }}>
                    <span>Address <span style={{ color: 'var(--danger)' }}>*</span></span>
                  </label>
                  <textarea
                    name="address"
                    value={customerForm.address}
                    onChange={handleCustomerInputChange}
                    rows={3}
                    disabled={loading}
                    autoComplete="street-address"
                    style={{
                      width: '100%',
                      padding: '0.75rem 1rem',
                      border: `2px solid ${errors.address ? '#ef4444' : 'var(--border)'}`,
                      borderRadius: '12px',
                      fontSize: '0.9375rem',
                      background: 'var(--bg-card)',
                      color: 'var(--text-header)',
                      transition: 'all 0.2s ease',
                      resize: 'vertical',
                      opacity: loading ? 0.7 : 1,
                      outline: 'none',
                      boxShadow: errors.address ? '0 0 0 3px rgba(239, 68, 68, 0.1)' : 'none'
                    }}
                    placeholder="Enter customer address"
                  ></textarea>
                  {formSubmitted && errors.address && (
                    <p style={{
                      color: '#ef4444',
                      fontSize: '0.875rem',
                      marginTop: '0.5rem',
                      fontWeight: 500,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.25rem'
                    }}>
                      {errors.address}
                    </p>
                  )}
                </div>

                <div style={{ flex: '1 1 280px' }}>
                  <label style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', fontWeight: 700, color: 'var(--text-header)', fontSize: '0.9375rem' }}>
                    <span>Shipping Address <span style={{ color: 'var(--danger)' }}></span></span>
                  </label>
                  <textarea
                    name="shippingAddress"
                    value={customerForm.shippingAddress}
                    onChange={handleCustomerInputChange}
                    rows={3}
                    disabled={loading}
                    autoComplete="shippingaddress"
                    style={{
                      width: '100%',
                      padding: '0.75rem 1rem',
                      border: `2px solid ${errors.shippingAddress ? '#ef4444' : 'var(--border)'}`,
                      borderRadius: '12px',
                      fontSize: '0.9375rem',
                      background: 'var(--bg-card)',
                      color: 'var(--text-header)',
                      transition: 'all 0.2s ease',
                      resize: 'vertical',
                      opacity: loading ? 0.7 : 1,
                      outline: 'none',
                      boxShadow: errors.shippingAddress ? '0 0 0 3px rgba(239, 68, 68, 0.1)' : 'none'
                    }}
                    placeholder="Enter Shipping address"
                  ></textarea>
                  {formSubmitted && errors.shippingAddress && (
                    <p style={{
                      color: '#ef4444',
                      fontSize: '0.875rem',
                      marginTop: '0.5rem',
                      fontWeight: 500,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.25rem'
                    }}>
                      {errors.shippingAddress}
                    </p>
                  )}
                </div>


                

                {/* <div style={{ flex: '1 1 280px' }}>
                  <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 700, color: 'var(--text-header)', fontSize: '0.9375rem' }}>
                    Note
                  </label>
                  <input
                    name="note"
                    value={customerForm.note}
                    onChange={handleCustomerInputChange}
                    rows={3}
                    disabled={loading}
                    style={{
                      width: '100%',
                      padding: '0.75rem 1rem',
                      border: '1px solid var(--border)',
                      borderRadius: '8px',
                      fontSize: '0.9375rem',
                      background: 'var(--bg-card)',
                      color: 'var(--text-header)',
                      transition: 'all 0.2s',
                      resize: 'vertical',
                      opacity: loading ? 0.7 : 1
                    }}
                    placeholder="Add any notes"
                  ></input>
                </div> */}





              </div>

              {/* Custom Fields Section */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {/* Admin: Add new field button (only when not editing customer) */}
                {isAdmin && !editingCustomerId && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ margin: 0, color: 'var(--text-header)', fontSize: '1rem' }}>Custom Fields</h3>
                    <MotionButton
                      type="button"
                      onClick={addCustomField}
                      disabled={loading}
                      style={{
                        padding: '0.5rem 1rem',
                        background: 'var(--primary)',
                        color: 'white',
                        border: 'none',
                        borderRadius: '8px',
                        fontSize: '0.875rem',
                        fontWeight: 600,
                        cursor: loading ? 'not-allowed' : 'pointer',
                        transition: 'all 0.2s',
                        opacity: loading ? 0.7 : 1
                      }}
                    >
                      Add Field
                    </MotionButton>
                  </div>
                )}
                
                {/* Render all custom fields in 2 columns */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
                  {customFieldsArray.map((field, index) => (
                    <div key={index}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                        <label style={{ marginBottom: 0, fontWeight: 700, color: 'var(--text-header)', fontSize: '0.9375rem' }}>
                          {field.key || 'Custom Field'}
                        </label>
                        {/* Only show edit/delete buttons for custom fields when NOT editing customer */}
                        {isAdmin && !editingCustomerId && (
                          <div style={{ display: 'flex', gap: '0.25rem', alignItems: 'center' }}>
                            <MotionButton
                              type="button"
                              onClick={() => {
                                setEditingFieldIndex(index)
                                setEditingFieldOldName(field.key)
                                setEditingFieldNewName(field.key)
                                setEditFieldPopupOpen(true)
                              }}
                              disabled={loading}
                              onMouseEnter={(e) => !loading && (e.currentTarget.style.background = 'rgba(0, 0, 0, 0.05)')}
                              onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                              style={{
                                padding: '0.25rem',
                                background: 'transparent',
                                color: 'var(--text-header)',
                                border: 'none',
                                borderRadius: '4px',
                                cursor: loading ? 'not-allowed' : 'pointer',
                                transition: 'all 0.2s',
                                opacity: loading ? 0.7 : 1,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center'
                              }}
                            >
                              <Edit2 size={16} />
                            </MotionButton>
                            <MotionButton
                              type="button"
                              onClick={() => removeCustomField(index, field.key)}
                              disabled={loading}
                              onMouseEnter={(e) => !loading && (e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)')}
                              onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                              style={{
                                padding: '0.25rem',
                                background: 'transparent',
                                color: 'var(--danger)',
                                border: 'none',
                                borderRadius: '4px',
                                cursor: loading ? 'not-allowed' : 'pointer',
                                transition: 'all 0.2s',
                                opacity: loading ? 0.7 : 1,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center'
                              }}
                            >
                              <X size={18} />
                            </MotionButton>
                          </div>
                        )}
                      </div>
                      <input
                        type="text"
                        value={field.value}
                        onChange={(e) => handleCustomFieldChange(index, 'value', e.target.value)}
                        disabled={loading}
                        style={{
                          width: '100%',
                          padding: '0.75rem 1rem',
                          border: '2px solid var(--border)',
                          borderRadius: '12px',
                          fontSize: '0.9375rem',
                          background: 'var(--bg-card)',
                          color: 'var(--text-header)',
                          transition: 'all 0.2s ease',
                          opacity: loading ? 0.7 : 1,
                          outline: 'none'
                        }}
                        placeholder={`Enter ${field.key || 'value'}`}
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '1rem', marginTop: '0.5rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                <MotionButton
                  type="submit"
                  disabled={loading}
                  style={{
                    padding: '0.875rem 1.5rem',
                    background: 'var(--primary)',
                    color: 'white',
                    border: 'none',
                    borderRadius: '8px',
                    fontSize: '0.9375rem',
                    fontWeight: 700,
                    cursor: loading ? 'not-allowed' : 'pointer',
                    transition: 'all 0.2s',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    opacity: loading ? 0.5 : 1
                  }}
                >
                  <Save size={16} />
                  {loading ? 'Saving...' : editingCustomerId ? 'Update Customer' : 'Save Customer'}
                </MotionButton>
                {!editingCustomerId && (
                  <MotionButton
                    type="button"
                    onClick={async () => {
                      // Reset custom fields array with permanent field names
                      const initialCustomFieldsArray = customFieldNames.map(fieldName => ({
                        key: fieldName,
                        value: ''
                      }))
                      setCustomFieldsArray(initialCustomFieldsArray)
                      // Reset customerForm
                      const initialCustomFields = {}
                      customFieldNames.forEach(fieldName => {
                        initialCustomFields[fieldName] = ''
                      })
                      setCustomerForm({
                        id: '',
                        customerName: '',
                        companyName: '',
                        contactNumber: '',
                        alternateNumber:'',
                        email: '',
                        address: '',
                        shippingAddress:'',
                        note: '',
                        customFields: initialCustomFields
                      });
                      await fetchNextCustomerId();
                      setErrors({});
                      setFormSubmitted(false);
                    }}
                    disabled={loading}
                    style={{
                      padding: '0.75rem 1.5rem',
                      background: 'var(--bg-main)',
                      color: 'var(--text-header)',
                      border: '1px solid var(--border)',
                      borderRadius: '8px',
                      fontSize: '0.9375rem',
                      fontWeight: 700,
                      cursor: loading ? 'not-allowed' : 'pointer',
                      transition: 'all 0.2s',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      opacity: loading ? 0.7 : 1
                    }}
                  >
                    <RotateCcw size={16} />
                    Reset
                  </MotionButton>
                )}
              </div>
            </form>
          </div>
        </div>
        </ActionMenuPortal>
      )}

      {/* Add Custom Field Popup */}
      {addFieldPopupOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.55)',
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem'
          }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setAddFieldPopupOpen(false)
          }}
        >
          <div
            className="card"
            style={{
              width: 'min(400px, 96vw)',
              maxHeight: '88vh',
              overflow: 'auto',
              padding: '2rem'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h3 style={{ margin: 0, color: 'var(--text-header)' }}>Add Custom Field</h3>
              <MotionButton
                type="button"
                onClick={() => setAddFieldPopupOpen(false)}
                style={{
                  padding: '0.5rem',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-muted)'
                }}
              >
                <X size={20} />
              </MotionButton>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              <div>
                <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 700, color: 'var(--text-header)', fontSize: '0.9375rem' }}>
                  Field Name
                </label>
                <input
                  type="text"
                  value={newFieldName}
                  onChange={(e) => setNewFieldName(e.target.value)}
                  autoFocus
                  style={{
                    width: '100%',
                    padding: '0.75rem 1rem',
                    border: '2px solid var(--border)',
                    borderRadius: '12px',
                    fontSize: '0.9375rem',
                    background: 'var(--bg-card)',
                    color: 'var(--text-header)',
                    outline: 'none'
                  }}
                  placeholder="Enter field name"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') saveNewCustomField()
                  }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <input
                  type="checkbox"
                  id="addToListTable"
                  checked={addToListTable}
                  onChange={(e) => setAddToListTable(e.target.checked)}
                  style={{
                    width: '1rem',
                    height: '1rem',
                    cursor: 'pointer'
                  }}
                />
                <label
                  htmlFor="addToListTable"
                  style={{
                    color: 'var(--text-header)',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  Add to customer list table
                </label>
              </div>

              <div style={{ display: 'flex', gap: '1rem', justifyContent: 'flex-end' }}>
                <MotionButton
                  type="button"
                  onClick={() => setAddFieldPopupOpen(false)}
                  style={{
                    padding: '0.75rem 1.5rem',
                    background: 'var(--bg-main)',
                    color: 'var(--text-header)',
                    border: '1px solid var(--border)',
                    borderRadius: '8px',
                    fontSize: '0.9375rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.2s'
                  }}
                >
                  Cancel
                </MotionButton>
                <MotionButton
                  type="button"
                  onClick={saveNewCustomField}
                  disabled={!newFieldName.trim()}
                  style={{
                    padding: '0.75rem 1.5rem',
                    background: 'var(--primary)',
                    color: 'white',
                    border: 'none',
                    borderRadius: '8px',
                    fontSize: '0.9375rem',
                    fontWeight: 700,
                    cursor: newFieldName.trim() ? 'pointer' : 'not-allowed',
                    transition: 'all 0.2s',
                    opacity: newFieldName.trim() ? 1 : 0.5
                  }}
                >
                  Add Field
                </MotionButton>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Custom Field Popup */}
      {editFieldPopupOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.55)',
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem'
          }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEditFieldPopupOpen(false)
          }}
        >
          <div
            className="card"
            style={{
              width: 'min(400px, 96vw)',
              maxHeight: '88vh',
              overflow: 'auto',
              padding: '2rem'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h3 style={{ margin: 0, color: 'var(--text-header)' }}>Edit Custom Field</h3>
              <MotionButton
                type="button"
                onClick={() => setEditFieldPopupOpen(false)}
                style={{
                  padding: '0.5rem',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-muted)'
                }}
              >
                <X size={20} />
              </MotionButton>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              <div>
                <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 700, color: 'var(--text-header)', fontSize: '0.9375rem' }}>
                  Field Name
                </label>
                <input
                  type="text"
                  value={editingFieldNewName}
                  onChange={(e) => setEditingFieldNewName(e.target.value)}
                  autoFocus
                  style={{
                    width: '100%',
                    padding: '0.75rem 1rem',
                    border: '2px solid var(--border)',
                    borderRadius: '12px',
                    fontSize: '0.9375rem',
                    background: 'var(--bg-card)',
                    color: 'var(--text-header)',
                    outline: 'none'
                  }}
                  placeholder="Enter new field name"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') renameCustomField()
                  }}
                />
              </div>

              <div style={{ display: 'flex', gap: '1rem', justifyContent: 'flex-end' }}>
                <MotionButton
                  type="button"
                  onClick={() => setEditFieldPopupOpen(false)}
                  style={{
                    padding: '0.75rem 1.5rem',
                    background: 'var(--bg-main)',
                    color: 'var(--text-header)',
                    border: '1px solid var(--border)',
                    borderRadius: '8px',
                    fontSize: '0.9375rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.2s'
                  }}
                >
                  Cancel
                </MotionButton>
                <MotionButton
                  type="button"
                  onClick={renameCustomField}
                  disabled={!editingFieldNewName.trim() || editingFieldNewName.trim() === editingFieldOldName}
                  style={{
                    padding: '0.75rem 1.5rem',
                    background: 'var(--primary)',
                    color: 'white',
                    border: 'none',
                    borderRadius: '8px',
                    fontSize: '0.9375rem',
                    fontWeight: 700,
                    cursor: (editingFieldNewName.trim() && editingFieldNewName.trim() !== editingFieldOldName) ? 'pointer' : 'not-allowed',
                    transition: 'all 0.2s',
                    opacity: (editingFieldNewName.trim() && editingFieldNewName.trim() !== editingFieldOldName) ? 1 : 0.5
                  }}
                >
                  Rename
                </MotionButton>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Customer List */}
      {(
        <div className="card customer-desktop-list" style={{ margin: '0 auto 0', width: '100%', padding: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.75rem', flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, color: 'var(--text-header)', fontSize: '1.25rem' }}>Customer List</h2>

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
                placeholder="Search any customer field..."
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
            <LoadingSkeleton loading name="customer-list" fallback={isMobile ? <SkeletonCardList rows={4} /> : <SkeletonTable columns={['18%', '18%', '14%', '24%', '16%', '10%']} rows={5} />} />
          ) : customers.length === 0 ? (
            <EmptyDataCard />
          ) : (
            <div>
              <div style={{ overflowX: 'auto', border: isAdmin ? '1px solid var(--border)' : 'none', borderRadius: '10px' }}>
                  <table style={{ width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', fontSize: '0.80rem' }}>
                    <thead>
                      <tr style={{ borderBottom: '2px solid var(--border)' }}>
                        <th
                          onClick={() => handleSort('companyName')}
                          style={{ width: '18%', textAlign: 'left', padding: '0.35rem 0.35rem', color: 'var(--text-header)', fontWeight: 700, cursor: 'pointer', userSelect: 'none', borderRight: isAdmin ? '1px solid var(--border)' : 'none' }}
                        >
                          Company Name {sortColumn === 'companyName' && (sortOrder === 'asc' ? '↑' : '↓')}
                        </th>
                        <th
                          onClick={() => handleSort('customerName')}
                          style={{ width: '18%', textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-header)', fontWeight: 700, cursor: 'pointer', userSelect: 'none', borderRight: isAdmin ? '1px solid var(--border)' : 'none' }}
                        >
                          Customer Name {sortColumn === 'customerName' && (sortOrder === 'asc' ? '↑' : '↓')}
                        </th>
                        <th
                          onClick={() => handleSort('contactNumber')}
                          style={{ width: '14%', textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-header)', fontWeight: 700, cursor: 'pointer', userSelect: 'none', borderRight: isAdmin ? '1px solid var(--border)' : 'none' }}
                        >
                          Mobile No {sortColumn === 'contactNumber' && (sortOrder === 'asc' ? '↑' : '↓')}
                        </th>
                        <th
                          onClick={() => handleSort('email')}
                          style={{ width: '24%', textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-header)', fontWeight: 700, cursor: 'pointer', userSelect: 'none', borderRight: isAdmin ? '1px solid var(--border)' : 'none' }}
                        >
                          Email {sortColumn === 'email' && (sortOrder === 'asc' ? '↑' : '↓')}
                        </th>
                        <th
                          onClick={() => handleSort('outstanding')}
                          style={{ width: '16%', textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-header)', fontWeight: 700, cursor: 'pointer', userSelect: 'none', borderRight: isAdmin ? '1px solid var(--border)' : 'none' }}
                        >
                          Outstanding {sortColumn === 'outstanding' && (sortOrder === 'asc' ? '↑' : '↓')}
                        </th>
                        {/* Custom columns */}
                        {customColumns.map((columnName) => (
                          <th
                            key={columnName}
                            onClick={() => handleSort(`customField_${columnName}`)}
                            style={{ textAlign: 'left', padding: '0.35rem 0.35rem', color: 'var(--text-header)', fontWeight: 700, cursor: 'pointer', userSelect: 'none', borderRight: isAdmin ? '1px solid var(--border)' : 'none' }}
                          >
                            {columnName} {sortColumn === `customField_${columnName}` && (sortOrder === 'asc' ? '↑' : '↓')}
                          </th>
                        ))}
                        <th style={{ width: '5%', textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-header)', fontWeight: 700 }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {customers.map((customer) => {
                        const customerName =
                          customer.customerName ||
                          `${customer.firstName || ''} ${customer.lastName || ''}`.replace(/\s+/g, ' ').trim()
                        const companyName = customer.companyName || ''
                        const mobile = customer.contactNumber || ''
                        const email = customer.email || ''
                        const outstandingAmount = customer.outstanding?.outstanding || 0
                      const outstanding = formatMoney(Math.abs(Number(outstandingAmount) || 0))
                        return (
                          <tr key={customer._id} style={{ borderBottom: '1px solid var(--border)' }}>
                            <td style={{ width: '18%', textAlign: 'left', padding: '0.35rem 0.35rem', color: 'var(--text-main)', borderRight: isAdmin ? '1px solid var(--border)' : 'none', whiteSpace: 'normal', overflowWrap: 'anywhere', wordBreak: 'break-word' }} title={String(companyName)}>
                              {companyName || '-'}
                            </td>
                            <td style={{ width: '18%', textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-main)', borderRight: isAdmin ? '1px solid var(--border)' : 'none', whiteSpace: 'normal', overflowWrap: 'anywhere', wordBreak: 'break-word' }} title={String(customerName)}>
                              {customerName || '-'}
                            </td>
                            <td style={{ width: '18%', textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-main)', borderRight: isAdmin ? '1px solid var(--border)' : 'none' }} title={String(mobile)}>
                              {mobile || '-'}
                            </td>
                            <td style={{ width: '18%', textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-main)', borderRight: isAdmin ? '1px solid var(--border)' : 'none', whiteSpace: 'normal', overflowWrap: 'anywhere', wordBreak: 'break-word' }} title={String(email)}>
                              {email || '-'}
                            </td>
                            <td style={{ width: '18%', textAlign: 'center', padding: '0.35rem 0.35rem', color: outstandingAmount < 0 ? '#16a34a' : (outstandingAmount > 0 ? 'var(--danger)' : 'var(--text-main)'), borderRight: isAdmin ? '1px solid var(--border)' : 'none' }} title={`${outstanding}`}>
                              ${outstanding}
                            </td>
                            {/* Custom column cells */}
                            {customColumns.map((columnName) => (
                              <td key={columnName} style={{ textAlign: 'center', padding: '0.35rem 0.35rem', color: 'var(--text-main)', borderRight: isAdmin ? '1px solid var(--border)' : 'none', whiteSpace: 'normal', overflowWrap: 'anywhere', wordBreak: 'break-word', minWidth: '180px' }} title={String(customer.customFields?.[columnName] || '-')}>
                                {customer.customFields?.[columnName] || '-'}
                              </td>
                            ))}
                            <td style={{ width: '5%', textAlign: 'center', padding: '0.35rem 0.35rem' }}>
                              <div style={{ position: 'relative' }}>
                                <MotionButton
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (openDropdownId === customer._id) {
                                      setOpenDropdownId(null);
                                      setDropdownCustomer(null);
                                    } else {
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      const { top, left, shouldOpenUp } = getActionDropdownPosition({
                                        rect,
                                        dropdownHeight: isAdmin ? 160 : 120
                                      });

                                      setDropdownPosition({ top, left });
                                      setDropdownUp(shouldOpenUp);
                                      setDropdownCustomer(customer);
                                      setOpenDropdownId(customer._id);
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
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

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
                    onClick={() => fetchCustomers(currentPage - 1, searchQuery)}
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
                      onClick={() => fetchCustomers(page, searchQuery)}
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
                    onClick={() => fetchCustomers(currentPage + 1, searchQuery)}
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

      {infoOpen && (
        <ActionMenuPortal>
          <div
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
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) closeInfo()
            }}
          >
          <div
            className="card"
            style={{
              width: 'min(520px, 96vw)',
              maxHeight: '88vh',
              overflow: 'auto',
              padding: '1.25rem'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem' }}>
              <div>
                <div style={{ fontSize: '1.05rem', fontWeight: 900, color: 'var(--text-header)' }}>Customer Details</div>
                {/* <div style={{ marginTop: 2, fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {infoCustomer?.customerName ? `${infoCustomer.customerName}` : 'Customer'}
                </div> */}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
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

            {/* Customer Details */}
            <div style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 200px' }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>Customer Name</div>
                  <div style={{ color: 'var(--text-header)', fontWeight: 700 }}>{infoCustomer?.customerName || '-'}</div>
                </div>
                <div style={{ flex: '1 1 200px' }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>Company Name</div>
                  <div style={{ color: 'var(--text-header)', fontWeight: 700 }}>{infoCustomer?.companyName || '-'}</div>
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 200px' }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>Contact Number</div>
                  <div style={{ color: 'var(--text-header)', fontWeight: 700 }}>{infoCustomer?.contactNumber || '-'}</div>
                </div>
                <div style={{ flex: '1 1 200px' }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>Alternate Contact Number</div>
                  <div style={{ color: 'var(--text-header)', fontWeight: 700 }}>{infoCustomer?.alternateNumber || '-'}</div>
                </div>

                <div style={{ flex: '1 1 200px' }}>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>Email</div>
                  <div style={{ color: 'var(--text-header)', fontWeight: 700 }}>{infoCustomer?.email || '-'}</div>
                </div>
              </div>


              {infoCustomer?.address && (
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>Address</div>
                  <div style={{ color: 'var(--text-header)', fontWeight: 700 }}>{infoCustomer.address}</div>
                </div>
              )}
              {infoCustomer?.shippingAddress && (
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>Shipping Address</div>
                  <div style={{ color: 'var(--text-header)', fontWeight: 700 }}>{infoCustomer.shippingAddress}</div>
                </div>
              )}

              {infoCustomer?.note && (
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>Note</div>
                  <div style={{ color: 'var(--text-header)', fontWeight: 700 }}>{infoCustomer.note}</div>
                </div>
              )}
              {/* Custom Fields as individual columns */}
              {infoCustomer?.customFields && (
                <>
                  {customFieldNames.length > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                      {customFieldNames.map((fieldName) => {
                        const value = infoCustomer.customFields?.[fieldName] || ''
                        if (!value) return null // Hide if no value
                        return (
                          <div key={fieldName} style={{ flex: '1 1 200px' }}>
                            <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>{fieldName}</div>
                            <div style={{ color: 'var(--text-header)', fontWeight: 700 }}>{value}</div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </>
              )}
            </div>

            {isAdmin && (
              (() => {
                const record = infoCustomer?.id ? `Customer • ${infoCustomer.id}` : 'Customer'
                const createdByName = infoCustomer?.createdBy?.fullName || '-'
                const createdByEmail = infoCustomer?.createdBy?.email || '-'
                const updatedByName = infoCustomer?.updatedBy?.fullName || infoCustomer?.updatedByName || '-'
                const updatedByEmail = infoCustomer?.updatedBy?.email || infoCustomer?.updatedByEmail || '-'

                const raw = Array.isArray(infoCustomer?.activity) ? infoCustomer.activity : []
                let activities = raw
                  .filter((a) => a && a.action && a.at)
                  .slice()
                  .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())

                if (activities.length === 0) {
                  const fallback = []
                  if (infoCustomer?.createdAt) {
                    fallback.push({
                      action: 'create',
                      at: infoCustomer.createdAt,
                      userName: createdByName,
                      userEmail: createdByEmail,
                      changes: []
                    })
                  }
                  if (infoCustomer?.updatedAt && infoCustomer?.createdAt && new Date(infoCustomer.updatedAt).getTime() !== new Date(infoCustomer.createdAt).getTime()) {
                    fallback.unshift({
                      action: 'update',
                      at: infoCustomer.updatedAt,
                      userName: updatedByName,
                      userEmail: updatedByEmail,
                      changes: []
                    })
                  }
                  activities = fallback
                }

                const items = activities.map((a, idx) => {
                  const isUpdate = a.action === 'update'
                  // Filter out customFields from changes
                  const filteredChanges = Array.isArray(a.changes) 
                    ? a.changes.filter(c => c.field !== 'customFields') 
                    : []
                  return {
                    key: `${a.action}-${new Date(a.at).getTime()}-${idx}`,
                    chip: isUpdate ? 'Update Customer' : 'Create Customer',
                    method: isUpdate ? 'PUT' : 'POST',
                    path: isUpdate ? API_ENDPOINTS.customerById(':id') : API_ENDPOINTS.customers,
                    at: a.at,
                    icon: isUpdate ? '✎' : '+',
                    iconBg: isUpdate ? '#dbeafe' : '#d1fae5',
                    iconColor: isUpdate ? '#1d4ed8' : '#065f46',
                    userName: a.userName || (isUpdate ? updatedByName : createdByName) || '-',
                    userEmail: a.userEmail || (isUpdate ? updatedByEmail : createdByEmail) || '-',
                    record,
                    changes: filteredChanges
                  }
                })

                return (
                  <div style={{ marginTop: '1rem' }}>
                    <div style={{ fontSize: '1.05rem', fontWeight: 900, color: 'var(--text-header)', marginBottom: '0.5rem' }}>Recent Activity</div>
                    {items.map((a, idx) => (
                      <div key={a.key} style={{ display: 'flex', gap: '0.9rem', padding: '0.75rem 0' }}>
                        <div style={{ width: 34, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                          <div
                            style={{
                              width: 28,
                              height: 28,
                              borderRadius: 10,
                              background: a.iconBg,
                              color: a.iconColor,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 900,
                              border: '1px solid rgba(0,0,0,0.04)'
                            }}
                          >
                            {a.icon}
                          </div>
                          {idx !== items.length - 1 && (
                            <div style={{ flex: 1, width: 2, background: 'var(--border)', opacity: 0.6, marginTop: 8 }} />
                          )}
                        </div>

                        <div
                          style={{
                            flex: 1,
                            background: 'transparent',
                            border: '1px solid var(--border)',
                            borderRadius: 14,
                            padding: '0.85rem 0.95rem'
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
                            <div
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                padding: '0.25rem 0.6rem',
                                borderRadius: 999,
                                background: 'transparent',
                                border: '1px solid var(--border)',
                                color: 'var(--text-header)',
                                fontWeight: 800,
                                fontSize: '0.85rem'
                              }}
                            >
                              {a.chip}
                            </div>
                            <div
                              style={{
                                padding: '0.2rem 0.55rem',
                                borderRadius: 999,
                                border: '1px solid var(--border)',
                                background: 'transparent',
                                color: 'var(--text-muted)',
                                fontSize: '0.78rem',
                                fontWeight: 800,
                                whiteSpace: 'nowrap'
                              }}
                            >
                              {infoLoading ? <SkeletonShape width={72} height={12} /> : formatTimeAgo(a.at)}
                            </div>
                          </div>

                          <div style={{ marginTop: 10, color: 'var(--text-header)', fontWeight: 800, fontSize: '0.93rem' }}>
                            {infoLoading ? <SkeletonShape width="36%" height={14} /> : a.userName}
                            <span style={{ color: 'var(--text-muted)', fontWeight: 700, marginLeft: 8 }}>
                              {infoLoading ? '' : a.userEmail && a.userEmail !== '-' ? `• ${a.userEmail}` : ''}
                            </span>
                          </div>

                          {Array.isArray(a.changes) && a.changes.length > 0 && (
                            <div style={{ marginTop: 10 }}>
                              <div style={{ color: 'var(--text-muted)', fontWeight: 900, fontSize: '0.85rem' }}>Recent Changes</div>
                              <div style={{ marginTop: 6, display: 'grid', gap: 4, color: 'var(--text-muted)', fontWeight: 700, fontSize: '0.82rem' }}>
                                {a.changes.map((c, i) => (
                                  <div key={`${c.field}-${i}`}>
                                    {c.field}: {c.from || '-'} → {c.to || '-'}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              })()
            )}

          </div>
        </div>
        </ActionMenuPortal>
      )}

      {/* Dropdown Menu */}
      {openDropdownId && dropdownCustomer && (
        <ActionMenuPortal>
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
              minWidth: '140px'
            }}
            onClick={(e) => e.stopPropagation()}
          >
          <MotionButton
            onClick={(e) => {
              e.stopPropagation();
              openInfo(dropdownCustomer);
              setOpenDropdownId(null);
              setDropdownCustomer(null);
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
          <MotionButton
            onClick={(e) => {
              e.stopPropagation();
              handleEditCustomer(dropdownCustomer);
              setOpenDropdownId(null);
              setDropdownCustomer(null);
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
              generateCustomerStatementPdf(dropdownCustomer);
              setOpenDropdownId(null);
              setDropdownCustomer(null);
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
            <FileText size={14} />
            PDF
          </MotionButton>
          {isAdmin && (
            <MotionButton
              onClick={(e) => {
                e.stopPropagation();
                setDeleteCustomer(dropdownCustomer);
                setOpenDropdownId(null);
                setDropdownCustomer(null);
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
          )}
          </div>
        </ActionMenuPortal>
      )}

      {isAdmin && deleteCustomer && (
        <ActionMenuPortal>
          <div
            role="presentation"
            onClick={() => {
              if (!deleteLoading) setDeleteCustomer(null)
            }}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 100000,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '1rem',
              background: 'rgba(0, 0, 0, 0.45)'
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="customer-delete-title"
              onClick={(event) => event.stopPropagation()}
              style={{
                width: 'min(100%, 420px)',
                padding: '1.25rem',
                border: '1px solid var(--border)',
                borderRadius: '12px',
                background: 'var(--bg-card)',
                boxShadow: '0 12px 40px rgba(0, 0, 0, 0.2)'
              }}
            >
              <h2 id="customer-delete-title" style={{ margin: '0 0 0.5rem', color: 'var(--text-header)', fontSize: '1.1rem' }}>
                Delete customer data
              </h2>
              <p style={{ margin: '0 0 1rem', color: 'var(--text-muted)' }}>
                Choose an action for {deleteCustomer.customerName || deleteCustomer.companyName || 'this customer'}.
              </p>
              <div style={{ display: 'grid', gap: '0.5rem' }}>
                {[
                  { scope: 'full', label: 'Delete Full' },
                  { scope: 'invoices', label: 'Only Invoice' },
                  { scope: 'payments', label: 'Only Payment' }
                ].map(({ scope, label }) => (
                  <MotionButton
                    key={scope}
                    type="button"
                    disabled={deleteLoading}
                    onClick={() => handleDeleteCustomer(deleteCustomer, scope)}
                    style={{
                      width: '100%',
                      padding: '0.65rem 0.75rem',
                      border: '1px solid var(--border)',
                      borderRadius: '8px',
                      background: 'var(--bg-card)',
                      color: scope === 'full' ? 'var(--danger)' : 'var(--text-header)',
                      textAlign: 'left',
                      cursor: deleteLoading ? 'not-allowed' : 'pointer',
                      fontWeight: 700
                    }}
                  >
                    {label}
                  </MotionButton>
                ))}
              </div>
              <MotionButton
                type="button"
                disabled={deleteLoading}
                onClick={() => setDeleteCustomer(null)}
                style={{
                  width: '100%',
                  marginTop: '0.75rem',
                  padding: '0.6rem',
                  border: 'none',
                  borderRadius: '8px',
                  background: 'transparent',
                  color: 'var(--text-muted)',
                  cursor: deleteLoading ? 'not-allowed' : 'pointer'
                }}
              >
                Cancel
              </MotionButton>
            </div>
          </div>
        </ActionMenuPortal>
      )}

      <CommonPDFViewer
        isOpen={pdfViewerOpen}
        onClose={() => setPdfViewerOpen(false)}
        pdfUrl={pdfBlobUrl}
        fileName={pdfFileName}
        title={pdfTitle}
      />
    </div>
  );
}

export default Customer
