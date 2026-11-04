export const moveMemoItemToInvoice = (items, memos, memoIndex, itemIndex) => {
  const invoiceItems = Array.isArray(items) ? items : [];
  const memoEntries = Array.isArray(memos) ? memos : [];
  const memo = memoEntries[memoIndex];
  const memoItems = Array.isArray(memo?.memoItems) ? memo.memoItems : [];
  const item = memoItems[itemIndex];
  if (!item) return { items: invoiceItems, memos: memoEntries };

  const movedItem = { ...item };
  if (movedItem.amount === '' || movedItem.amount === null || movedItem.amount === undefined) {
    const quantity = Number(movedItem.quantity);
    const rate = Number(movedItem.rate);
    movedItem.amount = Number.isFinite(quantity) && Number.isFinite(rate) ? quantity * rate : 0;
  }

  return {
    items: [...invoiceItems, movedItem],
    memos: memoEntries.flatMap((entry, index) => {
      if (index !== memoIndex) return [entry];
      const remainingItems = memoItems.filter((_, rowIndex) => rowIndex !== itemIndex);
      return remainingItems.length > 0 ? [{ ...entry, memoItems: remainingItems }] : [];
    })
  };
};

export const moveInvoiceItemToMemo = (items, memos, itemIndex, memoIndex = 0) => {
  const invoiceItems = Array.isArray(items) ? items : [];
  const memoEntries = Array.isArray(memos) ? memos : [];
  const item = invoiceItems[itemIndex];
  if (!item || !memoEntries[memoIndex]) return { items: invoiceItems, memos: memoEntries };

  return {
    items: invoiceItems.filter((_, index) => index !== itemIndex),
    memos: memoEntries.map((memo, index) => index === memoIndex
      ? { ...memo, memoItems: [...(Array.isArray(memo.memoItems) ? memo.memoItems : []), { ...item }] }
      : memo)
  };
};
