const express = require('express');
const router = express.Router();
const CompanySettings = require('../models/CompanySettings');
const { requireAuth } = require('../middleware/auth');
const { sendErrorResponse } = require('../utils/errorHandler');

const trimOptionalString = (value) => (typeof value === 'string' ? value.trim() : '');

// Get company settings
router.get('/', requireAuth, async (req, res) => {
  try {
    let settings = await CompanySettings.findOne();
    if (!settings) {
      settings = new CompanySettings();
      await settings.save();
    }
    return res.json({ settings });
  } catch (err) {
    return sendErrorResponse(res, err, 'Failed to get company settings', 500, 'companySettings.get');
  }
});

// Update company settings (only admin)
router.put('/', requireAuth, async (req, res) => {
  try {
    if (req.auth?.role !== 'admin') {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    let settings = await CompanySettings.findOne();
    if (!settings) {
      settings = new CompanySettings();
    }

    const {
      companyName,
      companyAddress,
      companyEmail,
      companyContactNumber,
      companyLogo,
      bankDetails
    } = req.body || {};

    if (companyName !== undefined) settings.companyName = trimOptionalString(companyName);
    if (companyAddress !== undefined) settings.companyAddress = trimOptionalString(companyAddress);
    if (companyEmail !== undefined) settings.companyEmail = trimOptionalString(companyEmail);
    if (companyContactNumber !== undefined) settings.companyContactNumber = trimOptionalString(companyContactNumber);
    if (companyLogo !== undefined) settings.companyLogo = typeof companyLogo === 'string' ? companyLogo : '';
    if (bankDetails && typeof bankDetails === 'object' && !Array.isArray(bankDetails)) {
      const currentBank = settings.bankDetails && typeof settings.bankDetails.toObject === 'function'
        ? settings.bankDetails.toObject()
        : (settings.bankDetails || {});
      settings.bankDetails = {
        ...currentBank,
        ...(bankDetails.bankName !== undefined ? { bankName: trimOptionalString(bankDetails.bankName) } : {}),
        ...(bankDetails.bankAddress !== undefined ? { bankAddress: trimOptionalString(bankDetails.bankAddress) } : {}),
        ...(bankDetails.accountNumber !== undefined ? { accountNumber: trimOptionalString(bankDetails.accountNumber) } : {}),
        ...(bankDetails.ifscCode !== undefined ? { ifscCode: trimOptionalString(bankDetails.ifscCode) } : {})
      };
    }

    const savedSettings = await settings.save();
    return res.json({ settings: savedSettings });
  } catch (err) {
    return sendErrorResponse(res, err, 'Failed to update company settings', 500, 'companySettings.update');
  }
});

module.exports = router;
