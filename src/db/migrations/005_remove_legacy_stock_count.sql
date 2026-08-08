drop trigger pedal_units_sync_legacy_stock_after_insert on pedal_units;
drop trigger pedal_units_sync_legacy_stock_after_delete on pedal_units;
drop trigger pedal_units_sync_legacy_stock_after_update on pedal_units;
drop function sync_legacy_pedal_stock_count();

alter table pedals drop column stock_count;
