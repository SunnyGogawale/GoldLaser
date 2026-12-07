const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const Invoice = require('../models/PurchaseInvoice');
const Customer = require('../models/Customer');
const Vendor = require('../models/Vendor');
const User = require('../models/User');
const { sendErrorResponse } = require('../utils/errorHandler');
const { ensureInvoiceProducts } = require('../utils/productCatalog');
const { buildInvoiceMergeUpdateOps } = require('../utils/invoiceDuplicateHandling');

const isObjectId = (value) => mongoose.Types.ObjectId.isValid(String(value || ''));

const getBearerToken = (req) => {
  const header = req.headers.authorization || '';
  const [type, token] = header.split(' ');
  if (type !== 'Bearer' || !token) return null;
  return token;
};

const requireAdmin = async (req, res, next) => {
  try {
    const token = getBearerToken(req);
    if (!token) return res.status(401).json({ message: 'Unauthorized' });

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const userId = decoded?.user?.id;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const user = await User.findById(userId);
    const roll = String(user?.roll || user?.role || 'user').toLowerCase();
    if (roll !== 'admin') return res.status(403).json({ message: 'Forbidden' });

    return next();
  } catch (err) {
    return res.status(401).json({ message: 'Unauthorized' });
  }
};

const getAuthUserId = (req) => {
  try {
    const token = getBearerToken(req);
    if (!token) return null;
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const userId = decoded?.user?.id || decoded?.id || decoded?.userId || decoded?._id;
    return userId ? String(userId) : null;
  } catch {
    return null;
  }
};

const getAuthUserInfo = async (req) => {
  try {
    const userId = getAuthUserId(req);
    if (!userId) return null;
    const user = await User.findById(userId).select('fullName email');
    return {
      id: userId,
      fullName: user?.fullName || '',
      email: user?.email || ''
    };
  } catch {
    return null;
  }
};

const toShortString = (value) => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      if (typeof value.toString === 'function' && value.toString !== Object.prototype.toString) {
        const s = value.toString();
        if (typeof s === 'string' && s !== '[object Object]') return s;
      }
      return String(value);
    }
  }
  return String(value);
};

const truncate = (s, max = 140) => {
  const str = String(s || '');
  if (str.length <= max) return str;
  return str.slice(0, max) + '…';
};

const normalizeInvoiceItem = (item) => {
  const source = item?.toObject?.() || item || {};
  const parsedAmount = Number(source.amount);
  const quantity = Number(source.quantity);
  const rate = Number(source.rate);
  const amount = source.amount === '' || source.amount === null || source.amount === undefined
    ? Number.isFinite(quantity) && Number.isFinite(rate) ? quantity * rate : 0
    : Number.isFinite(parsedAmount) ? parsedAmount : 0;
  const normalized = {
    ...source,
    product: String(source.product || ''),
    description: String(source.description || ''),
    amount
  };

  for (const field of ['quantity', 'rate']) {
    if (source[field] === '' || source[field] === null || source[field] === undefined) {
      delete normalized[field];
      continue;
    }

    const value = Number(source[field]);
    if (Number.isFinite(value)) normalized[field] = value;
    else delete normalized[field];
  }

  return normalized;
};

const calculateInvoiceTotal = (items) => (
  (Array.isArray(items) ? items : []).reduce((total, item) => total + (Number(item?.amount) || 0), 0)
);

const hasInvoiceItemContent = (item) => Boolean(
  String(item?.product || '').trim()
  || String(item?.description || '').trim()
  || Number(item?.amount) !== 0
  || item?.quantity !== undefined
  || item?.rate !== undefined
);

const matchesInvoiceSearch = (searchableParts, searchTerms) => {
  const searchableText = searchableParts
    .map((part) => String(part ?? ''))
    .join(' ')
    .toLowerCase();

  return searchTerms.every((term) => searchableText.includes(String(term).toLowerCase()));
};

const normalizeInvoiceValue = (field, value) => {
  if (value === null || value === undefined) return value;

  if (field === 'clientId') {
    return String(value?._id || value);
  }
  if (field === 'vendorId') {
    return String(value?._id || value);
  }

  if (field === 'invoiceDate') {
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toISOString().slice(0, 10);
  }

  if (field === 'totalAmount') {
    const n = Number(value);
    return Number.isFinite(n) ? n : value;
  }

  if (field === 'items') {
    const arr = Array.isArray(value) ? value : [];
    return arr.map(normalizeInvoiceItem);
  }

  if (field === 'attachments') {
    const arr = Array.isArray(value) ? value : [];
    return arr.map((attachment) => ({
      name: String(attachment?.name || ''),
      type: String(attachment?.type || ''),
      dataUrl: String(attachment?.dataUrl || '')
    }));
  }

  if (field === 'memos') {
    const arr = Array.isArray(value) ? value : [];
    return arr
      .filter((memo) => memo && (memo.title || memo.description || memo.id || memo.createdAt || Array.isArray(memo.memoItems)))
      .map((memo) => ({
        id: String(memo?.id || memo?._id || `memo-${Date.now()}-${Math.random().toString(16).slice(2)}`),
        title: String(memo?.title || ''),
        description: String(memo?.description || ''),
        memoItems: Array.isArray(memo?.memoItems)
          ? memo.memoItems.map(normalizeInvoiceItem)
          : [],
        createdAt: memo?.createdAt || new Date().toISOString()
      }));
  }

  return value;
};

// Helper function to get the next invoice number
async function getNextInvoiceNumber() {
  const invoices = await Invoice.find({}, 'invoiceNumber');
  let maxId = 0;

  for (const invoice of invoices) {
    if (invoice.invoiceNumber) {
      // Handle legacy format PINV123 and new format 00123
      let idNumber = 0;
      if (invoice.invoiceNumber.startsWith('PINV')) {
        idNumber = parseInt(invoice.invoiceNumber.replace('PINV', ''), 10);
      } else {
        idNumber = parseInt(invoice.invoiceNumber, 10);
      }

      if (!isNaN(idNumber) && idNumber > maxId) {
        maxId = idNumber;
      }
    }
  }

  const nextId = maxId + 1;
  return String(nextId).padStart(5, '0');
}

// Get next invoice number
router.get('/next-number', async (req, res) => {
  try {
    const generatedId = await getNextInvoiceNumber();
    res.json({ nextNumber: generatedId });
  } catch (err) {
    sendErrorResponse(res, err, 'Something went wrong. Please try again later.', 500, 'purchaseInvoices.nextNumber');
  }
});

// Get invoices with pagination
router.get('/', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 25;
    const skip = (page - 1) * limit;
    const search = String(req.query.search || '').trim();
    const searchTerms = search.toLowerCase().split(/\s+/).filter(Boolean);
    const sortColumn = req.query.sortColumn || 'invoiceDate';
    const sortOrder = req.query.sortOrder === 'asc' ? 1 : -1;

    let total = 0;
    let invoices;
    const directInvoiceSorts = ['invoiceDate', 'invoiceNumber', 'totalAmount'];
    const dbPaginated = !search && directInvoiceSorts.includes(sortColumn);
    const invoiceDbSort = sortColumn === 'invoiceNumber'
      ? { invoiceNumber: sortOrder, _id: sortOrder }
      : sortColumn === 'totalAmount'
        ? { totalAmount: sortOrder, invoiceDate: sortOrder, createdAt: sortOrder, _id: sortOrder }
        : { invoiceDate: sortOrder, createdAt: sortOrder, _id: sortOrder };
    if (dbPaginated) {
      [invoices, total] = await Promise.all([
        Invoice.find()
          .sort(invoiceDbSort)
          .skip(skip)
          .limit(limit)
          .lean(),
        Invoice.countDocuments()
      ]);
    } else {
      invoices = await Invoice.find()
        .sort({ invoiceDate: -1, createdAt: -1, _id: -1 })
        .lean();
    }

    // Fetch customers and vendors
    const customerIds = invoices.filter(inv => inv.clientType === 'Customer').map(inv => inv.clientId);
    const vendorIds = invoices.filter(inv => inv.clientType === 'Vendor').map(inv => inv.clientId);

    const customers = customerIds.length ? await Customer.find({ _id: { $in: customerIds } }) : [];
    const vendors = vendorIds.length ? await Vendor.find({ _id: { $in: vendorIds } }) : [];

    const customerMap = new Map(customers.map(c => [c._id.toString(), c]));
    const vendorMap = new Map(vendors.map(v => [v._id.toString(), v]));

    // Attach client data as vendorId
    const invoicesWithClients = invoices.map(inv => {
      const invObj = inv.toObject ? inv.toObject() : inv;
      if (invObj.clientType === 'Customer') {
        invObj.vendorId = customerMap.get(invObj.clientId?.toString()) || null;
      } else {
        invObj.vendorId = vendorMap.get(invObj.clientId?.toString()) || null;
      }
      return invObj;
    });

    // Filter by search
    let filteredInvoices = invoicesWithClients;
    if (search) {
      filteredInvoices = invoicesWithClients.filter((inv) => {
        const items = Array.isArray(inv.items) ? inv.items : [];
        const itemProducts = items.map((item) => String(item?.product || ''));
        const itemDescriptions = items.map((item) => String(item?.description || ''));
        const itemAmounts = items.map((item) => String(item?.amount ?? ''));
        const searchableParts = [
          inv.invoiceNumber,
          inv.transactionDescription,
          inv.invoiceDate,
          inv.totalAmount,
          inv.clientType,
          inv.vendorId?.id,
          inv.vendorId?.customerName,
          inv.vendorId?.vendorName,
          inv.vendorId?.companyName,
          inv.vendorId?.contactNumber,
          inv.vendorId?.alternateNumber,
          inv.vendorId?.email,
          inv.vendorId?.address,
          inv.vendorId?.shippingAddress,
          inv.vendorId?.note,
          ...itemProducts,
          ...itemDescriptions,
          ...itemAmounts
        ];

        return matchesInvoiceSearch(searchableParts, searchTerms);
      });
    }

    // Sort the filtered invoices
    filteredInvoices.sort((a, b) => {
      let aVal, bVal;
      switch(sortColumn) {
        case 'clientId':
        case 'vendorId':
          // Get client name for sorting
          aVal = (a.vendorId?.vendorName || a.vendorId?.customerName || '').toLowerCase();
          bVal = (b.vendorId?.vendorName || b.vendorId?.customerName || '').toLowerCase();
          break;
        case 'invoiceNumber':
          aVal = a.invoiceNumber || '';
          bVal = b.invoiceNumber || '';
          break;
        case 'invoiceDate':
          aVal = new Date(a.invoiceDate);
          bVal = new Date(b.invoiceDate);
          break;
        case 'totalAmount':
          aVal = a.totalAmount || 0;
          bVal = b.totalAmount || 0;
          break;
        case 'transactionDescription':
          aVal = (Array.isArray(a.items) ? a.items : [])
            .map((item) => String(item?.description || '').trim())
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          bVal = (Array.isArray(b.items) ? b.items : [])
            .map((item) => String(item?.description || '').trim())
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          break;
        default:
          aVal = new Date(a.invoiceDate);
          bVal = new Date(b.invoiceDate);
      }

      if (aVal < bVal) return -1 * sortOrder;
      if (aVal > bVal) return 1 * sortOrder;

      const aCreatedAt = new Date(a.createdAt || a.invoiceDate || 0).getTime();
      const bCreatedAt = new Date(b.createdAt || b.invoiceDate || 0).getTime();
      if (aCreatedAt < bCreatedAt) return -1 * sortOrder;
      if (aCreatedAt > bCreatedAt) return 1 * sortOrder;
      return 0;
    });

    // Get total count
    if (!dbPaginated) total = filteredInvoices.length;

    // Computed or text-derived sorting is paginated after in-memory processing; direct sorts use MongoDB pagination.
    const paginatedInvoices = dbPaginated ? filteredInvoices : filteredInvoices.slice(skip, skip + limit);

    // Fetch user data for createdBy
    const userIds = paginatedInvoices.map(inv => inv.createdBy).filter(Boolean);
    const users = userIds.length ? await User.find({ _id: { $in: userIds } }) : [];
    const userMap = new Map(users.map(u => [u._id.toString(), u]));

    // Attach user data
    const finalInvoices = paginatedInvoices.map(inv => {
      const user = inv.createdBy ? userMap.get(inv.createdBy.toString()) : null;
      const hasCreatedBy = user && (user.fullName || user.email || user._id);
      const createdByName = user?.fullName || inv?.createdByName || '';
      const createdByEmail = user?.email || inv?.createdByEmail || '';
      return {
        ...inv,
        createdBy: hasCreatedBy
          ? { _id: user._id, fullName: user.fullName, email: user.email, roll: user.roll }
          : { _id: inv?.createdBy || null, fullName: createdByName || null, email: createdByEmail || null, roll: null },
        createdByName,
        createdByEmail
      };
    });

    res.json({
      invoices: finalInvoices,
      total,
      page,
      totalPages: Math.ceil(total / limit)
    });
  } catch (err) {
    sendErrorResponse(res, err, 'Something went wrong. Please try again later.', 500, 'purchaseInvoices.list');
  }
});

const getPurchaseInvoiceWithClient = async (id) => {
  const invoice = await Invoice.findById(id)
    .populate('createdBy', 'fullName email roll')
    .populate('updatedBy', 'fullName email roll');
  if (!invoice) return null;
  
  let client = null;
  if (invoice.clientType === 'Customer') {
    client = await Customer.findById(invoice.clientId);
  } else {
    client = await Vendor.findById(invoice.clientId);
  }
  
  const invoiceObj = invoice.toObject();
  invoiceObj.vendorId = client;
  return invoiceObj;
};

router.get('/detail/:id', async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid invoice id' });
    const invoice = await getPurchaseInvoiceWithClient(req.params.id);
    if (!invoice) return res.status(404).json({ message: 'Invoice not found' });
    if (invoice.createdBy && (!invoice.createdByName || !invoice.createdByEmail)) {
      invoice.createdByName = invoice.createdByName || invoice.createdBy?.fullName || '';
      invoice.createdByEmail = invoice.createdByEmail || invoice.createdBy?.email || '';
      await invoice.save();
    }
    if (invoice.updatedBy && (!invoice.updatedByName || !invoice.updatedByEmail)) {
      invoice.updatedByName = invoice.updatedByName || invoice.updatedBy?.fullName || '';
      invoice.updatedByEmail = invoice.updatedByEmail || invoice.updatedBy?.email || '';
      await invoice.save();
    }
    if (!Array.isArray(invoice.activity) || invoice.activity.length === 0) {
      const activity = [];
      activity.push({
        action: 'create',
        at: invoice.createdAt || new Date(),
        userId: invoice.createdBy?._id || invoice.createdBy || null,
        userName: invoice.createdBy?.fullName || invoice.createdByName || '',
        userEmail: invoice.createdBy?.email || invoice.createdByEmail || ''
      });
      if (
        invoice.updatedAt &&
        invoice.createdAt &&
        new Date(invoice.updatedAt).getTime() !== new Date(invoice.createdAt).getTime() &&
        (invoice.updatedBy || invoice.updatedByName || invoice.updatedByEmail)
      ) {
        activity.unshift({
          action: 'update',
          at: invoice.updatedAt,
          userId: invoice.updatedBy?._id || invoice.updatedBy || null,
          userName: invoice.updatedBy?.fullName || invoice.updatedByName || '',
          userEmail: invoice.updatedBy?.email || invoice.updatedByEmail || ''
        });
      }
      invoice.activity = activity;
      await invoice.save();
    }
    res.json(invoice);
  } catch (err) {
    sendErrorResponse(res, err, 'Something went wrong. Please try again later.', 500, 'purchaseInvoices.detail');
  }
});

router.get('/:id/history', requireAdmin, async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid invoice id' });
    const invoice = await Invoice.findById(req.params.id, {
      activity: 1,
      createdByName: 1,
      createdAt: 1,
      updatedByName: 1,
      updatedAt: 1
    });
    if (!invoice) return res.status(404).json({ message: 'Invoice not found' });

    return res.json({
      createdBy: invoice.createdByName || '-',
      createdAt: invoice.createdAt,
      updatedBy: invoice.updatedByName || '-',
      updatedAt: invoice.updatedAt,
      activity: Array.isArray(invoice.activity) ? invoice.activity : []
    });
  } catch (err) {
    return sendErrorResponse(res, err, 'Failed to load invoice history', 500, 'purchaseInvoices.history');
  }
});

router.get('/:id', async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid invoice id' });
    const invoice = await getPurchaseInvoiceWithClient(req.params.id);
    if (!invoice) return res.status(404).json({ message: 'Invoice not found' });
    if (invoice.createdBy && (!invoice.createdByName || !invoice.createdByEmail)) {
      invoice.createdByName = invoice.createdByName || invoice.createdBy?.fullName || '';
      invoice.createdByEmail = invoice.createdByEmail || invoice.createdBy?.email || '';
      await invoice.save();
    }
    if (invoice.updatedBy && (!invoice.updatedByName || !invoice.updatedByEmail)) {
      invoice.updatedByName = invoice.updatedByName || invoice.updatedBy?.fullName || '';
      invoice.updatedByEmail = invoice.updatedByEmail || invoice.updatedBy?.email || '';
      await invoice.save();
    }
    res.json(invoice);
  } catch (err) {
    sendErrorResponse(res, err, 'Something went wrong. Please try again later.', 500, 'purchaseInvoices.get');
  }
});

// Add a new invoice
router.post('/', async (req, res) => {
  try {
    let generatedId = req.body.invoiceNumber;
    
    if (!generatedId) {
      generatedId = await getNextInvoiceNumber();
    }

    const authUser = await getAuthUserInfo(req);
    const normalizedItems = normalizeInvoiceValue('items', req.body.items || []).filter(hasInvoiceItemContent);
    await ensureInvoiceProducts(normalizedItems, authUser?.id);
    const normalizedMemos = normalizeInvoiceValue('memos', req.body.memos || []);
    if (!req.body.clientId || !isObjectId(req.body.clientId)) {
      return res.status(400).json({ message: 'Valid client is required' });
    }
    if (!req.body.invoiceDate) {
      return res.status(400).json({ message: 'Invoice date is required' });
    }
    const hasMemoItems = normalizedMemos.some((memo) => memo.memoItems.some(hasInvoiceItemContent));
    if (normalizedItems.length === 0 && !hasMemoItems) {
      return res.status(400).json({ message: 'At least one item is required' });
    }
    const invoiceTotal = calculateInvoiceTotal(normalizedItems);

    const existingInvoice = generatedId
      ? await Invoice.findOne({ invoiceNumber: generatedId })
      : null;

    if (existingInvoice) {
      const { updateOps } = buildInvoiceMergeUpdateOps({
        existingInvoice,
        incomingItems: normalizedItems,
        transactionDescription: req.body.transactionDescription,
        invoiceDate: req.body.invoiceDate,
        authUser
      });

      if (normalizedMemos.length > 0) {
        updateOps.$push.memos = { $each: normalizedMemos };
      }

      const updatedInvoice = await Invoice.findByIdAndUpdate(existingInvoice._id, updateOps, { new: true });
      return res.status(200).json(updatedInvoice);
    }

    const invoice = new Invoice({
      invoiceNumber: generatedId,
      transactionDescription: String(req.body.transactionDescription || '').trim(),
      clientId: req.body.clientId,
      clientType: req.body.clientType || 'Vendor',
      invoiceDate: req.body.invoiceDate,
      items: normalizedItems,
      memos: normalizedMemos,
      attachments: normalizeInvoiceValue('attachments', req.body.attachments),
      totalAmount: invoiceTotal,
      createdBy: authUser?.id || null,
      createdByName: authUser?.fullName || '',
      createdByEmail: authUser?.email || '',
      activity: [
        {
          action: 'create',
          at: new Date(),
          userId: authUser?.id || null,
          userName: authUser?.fullName || '',
          userEmail: authUser?.email || ''
        }
      ]
    });

    const newInvoice = await invoice.save();
    res.status(201).json(newInvoice);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ message: 'Invoice number must be unique. An invoice with this number already exists.' });
    }
    sendErrorResponse(res, err, 'Something went wrong. Please try again later.', 400, 'purchaseInvoices.create');
  }
});

// Update an invoice
router.put('/:id', async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid invoice id' });
    const existing = await Invoice.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Invoice not found' });

    const update = { ...req.body };
    delete update.createdBy;
    delete update.createdByName;
    delete update.createdByEmail;
    delete update.updatedBy;
    delete update.updatedByName;
    delete update.updatedByEmail;
    delete update.activity;

    const authUser = await getAuthUserInfo(req);
    if (Array.isArray(update.items)) {
      update.items = normalizeInvoiceValue('items', update.items).filter(hasInvoiceItemContent);
    }
    if (Array.isArray(update.memos)) {
      update.memos = normalizeInvoiceValue('memos', update.memos);
    }
    const resultingItems = Array.isArray(update.items) ? update.items : normalizeInvoiceValue('items', existing.items);
    const resultingMemos = Array.isArray(update.memos) ? update.memos : normalizeInvoiceValue('memos', existing.memos);
    if (resultingItems.length === 0 && !resultingMemos.some((memo) => memo.memoItems.some(hasInvoiceItemContent))) {
      return res.status(400).json({ message: 'At least one item is required' });
    }
    update.totalAmount = calculateInvoiceTotal(resultingItems);
    await ensureInvoiceProducts(update.items, authUser?.id);
    update.updatedBy = authUser?.id || null;
    update.updatedByName = authUser?.fullName || '';
    update.updatedByEmail = authUser?.email || '';

    const updateOp = {
      $set: update,
      $push: {
        activity: {
          action: 'update',
          at: new Date(),
          userId: authUser?.id || null,
          userName: authUser?.fullName || '',
          userEmail: authUser?.email || '',
          changes: []
        }
      }
    };

    const changes = [];
    const recordChange = (field, fromVal, toVal) => {
      const fromS = truncate(toShortString(normalizeInvoiceValue(field, fromVal)));
      const toS = truncate(toShortString(normalizeInvoiceValue(field, toVal)));
      if (fromS === toS) return;
      changes.push({ field, from: fromS, to: toS });
    };
    const fieldsToCheck = Object.keys(update).filter(
      (k) => !['updatedBy', 'updatedByName', 'updatedByEmail'].includes(k)
    );
    for (const key of fieldsToCheck) {
      if (key === 'items') {
        const fromItems = normalizeInvoiceValue('items', existing.items);
        const toItems = normalizeInvoiceValue('items', update.items);
        const maxLen = Math.max(fromItems.length, toItems.length);
        for (let i = 0; i < maxLen; i++) {
          const fromItem = fromItems[i] || { product: '', description: '', amount: 0 };
          const toItem = toItems[i] || { product: '', description: '', amount: 0 };
          recordChange(`item${i + 1}.product`, fromItem.product, toItem.product);
          recordChange(`item${i + 1}.description`, fromItem.description, toItem.description);
          recordChange(`item${i + 1}.amount`, fromItem.amount, toItem.amount);
        }
        continue;
      }
      recordChange(key, existing[key], update[key]);
    }
    updateOp.$push.activity.changes = changes;

    const invoice = await Invoice.findByIdAndUpdate(req.params.id, updateOp, { new: true });
    res.json(invoice);
  } catch (err) {
    sendErrorResponse(res, err, 'Something went wrong. Please try again later.', 400, 'purchaseInvoices.update');
  }
});

// Bulk delete invoices
router.post('/bulk-delete', async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(Boolean) : [];
    if (ids.length === 0) {
      return res.status(400).json({ message: 'Select at least one invoice to delete.' });
    }

    await Invoice.deleteMany({ _id: { $in: ids } });
    res.json({ message: 'Invoices deleted', deletedCount: ids.length });
  } catch (err) {
    sendErrorResponse(res, err, 'Something went wrong. Please try again later.', 500, 'purchaseInvoices.bulkDelete');
  }
});

// Delete an invoice
router.delete('/:id', async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid invoice id' });
    await Invoice.findByIdAndDelete(req.params.id);
    res.json({ message: 'Invoice deleted' });
  } catch (err) {
    sendErrorResponse(res, err, 'Something went wrong. Please try again later.', 500, 'purchaseInvoices.delete');
  }
});

module.exports = router;
module.exports.normalizeInvoiceValue = normalizeInvoiceValue;
module.exports.matchesInvoiceSearch = matchesInvoiceSearch;
module.exports.calculateInvoiceTotal = calculateInvoiceTotal;
module.exports.hasInvoiceItemContent = hasInvoiceItemContent;
