export const itemTypes = ['tool','component','equipment','material','chemical','consumable','instrument','spare_part'];
const units = ['pcs','kg','L','box'];

export const purchaseDropdowns = { Type: itemTypes, Unit: units };
export const inventoryDropdowns = {
  ...purchaseDropdowns,
  Status: ['available','in_use','damaged','needs_repair','needs_replacement','low_stock','retired'],
};
export const dropdownHint = ['Dropdowns', 'Select a cell in a choice column to see its list. LabOS validates entries at import.'];
