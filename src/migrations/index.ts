import * as migration_20261017_194746_initial from './20261017_194746_initial';
import * as migration_20261017_215421_business_information from './20261017_215421_business_information';
import * as migration_20261018_135207_business_contacts_and_logo from './20261018_135207_business_contacts_and_logo';
import * as migration_20261018_140414_receipt_vouchers from './20261018_140414_receipt_vouchers';
import * as migration_20261018_143226_receipt_voucher_status_workflow from './20261018_143226_receipt_voucher_status_workflow';
import * as migration_20261018_191417_default_vat_exclusive_products from './20261018_191417_default_vat_exclusive_products';
import * as migration_20261117_105643_service_board_and_dashboard from './20261117_105643_service_board_and_dashboard';
import * as migration_20261117_123954_country_profiles from './20261117_123954_country_profiles';
import * as migration_20261117_132500_nullable_product_names from './20261117_132500_nullable_product_names';
import * as migration_20261118_123605_employee_assignments from './20261118_123605_employee_assignments';
import * as migration_20261118_130246_historical_sales_backfill from './20261118_130246_historical_sales_backfill';
import * as migration_20261118_180955_employee_payroll_schema from './20261118_180955_employee_payroll_schema';
import * as migration_20261119_080747_business_reports_expenses from './20261119_080747_business_reports_expenses';
import * as migration_20261123_094130_money_owed from './20261123_094130_money_owed';
import * as migration_20261124_063243_money_product_prices from './20261124_063243_money_product_prices';
import * as migration_20261124_083113_people_details from './20261124_083113_people_details';
import * as migration_20261125_174657_pos_access from './20261125_174657_pos_access';
import * as migration_20261126_064130_supplies from './20261126_064130_supplies';
import * as migration_20261126_070707_supply_usage_details from './20261126_070707_supply_usage_details';
import * as migration_20261126_080156_supply_costs from './20261126_080156_supply_costs';
import * as migration_20261127_055314_supply_stock from './20261127_055314_supply_stock';
import * as migration_20261127_092810_cash_summary from './20261127_092810_cash_summary';
import * as migration_20261127_145338_always_on_cash from './20261127_145338_always_on_cash';
import * as migration_20261127_160135_daily_cash_closing from './20261127_160135_daily_cash_closing';
import * as migration_20261128_000000_backfill_product_skus from './20261128_000000_backfill_product_skus';
import * as migration_20261128_010914_daily_cash_openings from './20261128_010914_daily_cash_openings';
import * as migration_20261128_014532_cash_for_tomorrow from './20261128_014532_cash_for_tomorrow';
import * as migration_20261128_015304_editable_cash_closing from './20261128_015304_editable_cash_closing';
import * as migration_20261129_050953_stock_management from './20261129_050953_stock_management';
import * as migration_20261130_150500_stock_unit_fallback_cost from './20261130_150500_stock_unit_fallback_cost';
import * as migration_20261202_060021_cash_handovers from './20261202_060021_cash_handovers';
import * as migration_20261202_184951_cash_closing_review from './20261202_184951_cash_closing_review';
import * as migration_20261203_093204_cash_movement_shift from './20261203_093204_cash_movement_shift';
import * as migration_20261210_114740_shared_stock_units from './20261210_114740_shared_stock_units';
import * as migration_20261211_134121_checkout_purchase from './20261211_134121_checkout_purchase';
import * as migration_20261212_102252_invoice_credit_notes from './20261212_102252_invoice_credit_notes';
import * as migration_20261216_191550_savings_goals from './20261216_191550_savings_goals';
import * as migration_20261216_220956_savings_goal_amounts from './20261216_220956_savings_goal_amounts';
import * as migration_20261220_174107_product_internal_info from './20261220_174107_product_internal_info';
import * as migration_20261221_173429_stock_count_history from './20261221_173429_stock_count_history';
import * as migration_20261221_185210_product_categories from './20261221_185210_product_categories';
import * as migration_20261222_092017_category_details from './20261222_092017_category_details';
import * as migration_20261222_101432_stock_count_cost_corrections from './20261222_101432_stock_count_cost_corrections';
import * as migration_20261222_153222_stock_cost_rate_precision from './20261222_153222_stock_cost_rate_precision';
import * as migration_20261224_081420_money_ledgers from './20261224_081420_money_ledgers';
import * as migration_20261229_145114_invoice_number_history from './20261229_145114_invoice_number_history';
import * as migration_20261230_220640_purchase_corrections from './20261230_220640_purchase_corrections';
import * as migration_20261231_074927_product_charges from './20261231_074927_product_charges';
import * as migration_20261231_110452_unit_price_ranges from './20261231_110452_unit_price_ranges';
import * as migration_20270101_104708_financial_outflows from './20270101_104708_financial_outflows';
import * as migration_20270101_201234_payment_profit_and_invoice_order from './20270101_201234_payment_profit_and_invoice_order';

export const migrations = [
  {
    up: migration_20261017_194746_initial.up,
    down: migration_20261017_194746_initial.down,
    name: '20261017_194746_initial',
  },
  {
    up: migration_20261017_215421_business_information.up,
    down: migration_20261017_215421_business_information.down,
    name: '20261017_215421_business_information',
  },
  {
    up: migration_20261018_135207_business_contacts_and_logo.up,
    down: migration_20261018_135207_business_contacts_and_logo.down,
    name: '20261018_135207_business_contacts_and_logo',
  },
  {
    up: migration_20261018_140414_receipt_vouchers.up,
    down: migration_20261018_140414_receipt_vouchers.down,
    name: '20261018_140414_receipt_vouchers',
  },
  {
    up: migration_20261018_143226_receipt_voucher_status_workflow.up,
    down: migration_20261018_143226_receipt_voucher_status_workflow.down,
    name: '20261018_143226_receipt_voucher_status_workflow',
  },
  {
    up: migration_20261018_191417_default_vat_exclusive_products.up,
    down: migration_20261018_191417_default_vat_exclusive_products.down,
    name: '20261018_191417_default_vat_exclusive_products',
  },
  {
    up: migration_20261117_105643_service_board_and_dashboard.up,
    down: migration_20261117_105643_service_board_and_dashboard.down,
    name: '20261117_105643_service_board_and_dashboard',
  },
  {
    up: migration_20261117_123954_country_profiles.up,
    down: migration_20261117_123954_country_profiles.down,
    name: '20261117_123954_country_profiles',
  },
  {
    up: migration_20261117_132500_nullable_product_names.up,
    down: migration_20261117_132500_nullable_product_names.down,
    name: '20261117_132500_nullable_product_names',
  },
  {
    up: migration_20261118_123605_employee_assignments.up,
    down: migration_20261118_123605_employee_assignments.down,
    name: '20261118_123605_employee_assignments',
  },
  {
    up: migration_20261118_130246_historical_sales_backfill.up,
    down: migration_20261118_130246_historical_sales_backfill.down,
    name: '20261118_130246_historical_sales_backfill',
  },
  {
    up: migration_20261118_180955_employee_payroll_schema.up,
    down: migration_20261118_180955_employee_payroll_schema.down,
    name: '20261118_180955_employee_payroll_schema',
  },
  {
    up: migration_20261119_080747_business_reports_expenses.up,
    down: migration_20261119_080747_business_reports_expenses.down,
    name: '20261119_080747_business_reports_expenses',
  },
  {
    up: migration_20261123_094130_money_owed.up,
    down: migration_20261123_094130_money_owed.down,
    name: '20261123_094130_money_owed',
  },
  {
    up: migration_20261124_063243_money_product_prices.up,
    down: migration_20261124_063243_money_product_prices.down,
    name: '20261124_063243_money_product_prices',
  },
  {
    up: migration_20261124_083113_people_details.up,
    down: migration_20261124_083113_people_details.down,
    name: '20261124_083113_people_details',
  },
  {
    up: migration_20261125_174657_pos_access.up,
    down: migration_20261125_174657_pos_access.down,
    name: '20261125_174657_pos_access',
  },
  {
    up: migration_20261126_064130_supplies.up,
    down: migration_20261126_064130_supplies.down,
    name: '20261126_064130_supplies',
  },
  {
    up: migration_20261126_070707_supply_usage_details.up,
    down: migration_20261126_070707_supply_usage_details.down,
    name: '20261126_070707_supply_usage_details',
  },
  {
    up: migration_20261126_080156_supply_costs.up,
    down: migration_20261126_080156_supply_costs.down,
    name: '20261126_080156_supply_costs',
  },
  {
    up: migration_20261127_055314_supply_stock.up,
    down: migration_20261127_055314_supply_stock.down,
    name: '20261127_055314_supply_stock',
  },
  {
    up: migration_20261127_092810_cash_summary.up,
    down: migration_20261127_092810_cash_summary.down,
    name: '20261127_092810_cash_summary',
  },
  {
    up: migration_20261127_145338_always_on_cash.up,
    down: migration_20261127_145338_always_on_cash.down,
    name: '20261127_145338_always_on_cash',
  },
  {
    up: migration_20261127_160135_daily_cash_closing.up,
    down: migration_20261127_160135_daily_cash_closing.down,
    name: '20261127_160135_daily_cash_closing',
  },
  {
    up: migration_20261128_000000_backfill_product_skus.up,
    down: migration_20261128_000000_backfill_product_skus.down,
    name: '20261128_000000_backfill_product_skus',
  },
  {
    up: migration_20261128_010914_daily_cash_openings.up,
    down: migration_20261128_010914_daily_cash_openings.down,
    name: '20261128_010914_daily_cash_openings',
  },
  {
    up: migration_20261128_014532_cash_for_tomorrow.up,
    down: migration_20261128_014532_cash_for_tomorrow.down,
    name: '20261128_014532_cash_for_tomorrow',
  },
  {
    up: migration_20261128_015304_editable_cash_closing.up,
    down: migration_20261128_015304_editable_cash_closing.down,
    name: '20261128_015304_editable_cash_closing',
  },
  {
    up: migration_20261129_050953_stock_management.up,
    down: migration_20261129_050953_stock_management.down,
    name: '20261129_050953_stock_management',
  },
  {
    up: migration_20261130_150500_stock_unit_fallback_cost.up,
    down: migration_20261130_150500_stock_unit_fallback_cost.down,
    name: '20261130_150500_stock_unit_fallback_cost',
  },
  {
    up: migration_20261202_060021_cash_handovers.up,
    down: migration_20261202_060021_cash_handovers.down,
    name: '20261202_060021_cash_handovers',
  },
  {
    up: migration_20261202_184951_cash_closing_review.up,
    down: migration_20261202_184951_cash_closing_review.down,
    name: '20261202_184951_cash_closing_review',
  },
  {
    up: migration_20261203_093204_cash_movement_shift.up,
    down: migration_20261203_093204_cash_movement_shift.down,
    name: '20261203_093204_cash_movement_shift',
  },
  {
    up: migration_20261210_114740_shared_stock_units.up,
    down: migration_20261210_114740_shared_stock_units.down,
    name: '20261210_114740_shared_stock_units',
  },
  {
    up: migration_20261211_134121_checkout_purchase.up,
    down: migration_20261211_134121_checkout_purchase.down,
    name: '20261211_134121_checkout_purchase',
  },
  {
    up: migration_20261212_102252_invoice_credit_notes.up,
    down: migration_20261212_102252_invoice_credit_notes.down,
    name: '20261212_102252_invoice_credit_notes',
  },
  {
    up: migration_20261216_191550_savings_goals.up,
    down: migration_20261216_191550_savings_goals.down,
    name: '20261216_191550_savings_goals',
  },
  {
    up: migration_20261216_220956_savings_goal_amounts.up,
    down: migration_20261216_220956_savings_goal_amounts.down,
    name: '20261216_220956_savings_goal_amounts',
  },
  {
    up: migration_20261220_174107_product_internal_info.up,
    down: migration_20261220_174107_product_internal_info.down,
    name: '20261220_174107_product_internal_info',
  },
  {
    up: migration_20261221_173429_stock_count_history.up,
    down: migration_20261221_173429_stock_count_history.down,
    name: '20261221_173429_stock_count_history',
  },
  {
    up: migration_20261221_185210_product_categories.up,
    down: migration_20261221_185210_product_categories.down,
    name: '20261221_185210_product_categories',
  },
  {
    up: migration_20261222_092017_category_details.up,
    down: migration_20261222_092017_category_details.down,
    name: '20261222_092017_category_details',
  },
  {
    up: migration_20261222_101432_stock_count_cost_corrections.up,
    down: migration_20261222_101432_stock_count_cost_corrections.down,
    name: '20261222_101432_stock_count_cost_corrections',
  },
  {
    up: migration_20261222_153222_stock_cost_rate_precision.up,
    down: migration_20261222_153222_stock_cost_rate_precision.down,
    name: '20261222_153222_stock_cost_rate_precision',
  },
  {
    up: migration_20261224_081420_money_ledgers.up,
    down: migration_20261224_081420_money_ledgers.down,
    name: '20261224_081420_money_ledgers',
  },
  {
    up: migration_20261229_145114_invoice_number_history.up,
    down: migration_20261229_145114_invoice_number_history.down,
    name: '20261229_145114_invoice_number_history',
  },
  {
    up: migration_20261230_220640_purchase_corrections.up,
    down: migration_20261230_220640_purchase_corrections.down,
    name: '20261230_220640_purchase_corrections',
  },
  {
    up: migration_20261231_074927_product_charges.up,
    down: migration_20261231_074927_product_charges.down,
    name: '20261231_074927_product_charges',
  },
  {
    up: migration_20261231_110452_unit_price_ranges.up,
    down: migration_20261231_110452_unit_price_ranges.down,
    name: '20261231_110452_unit_price_ranges',
  },
  {
    up: migration_20270101_104708_financial_outflows.up,
    down: migration_20270101_104708_financial_outflows.down,
    name: '20270101_104708_financial_outflows',
  },
  {
    up: migration_20270101_201234_payment_profit_and_invoice_order.up,
    down: migration_20270101_201234_payment_profit_and_invoice_order.down,
    name: '20270101_201234_payment_profit_and_invoice_order'
  },
];
