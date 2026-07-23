alter table pedals
  drop constraint if exists pedals_asset_source_check;

alter table pedals
  add column image_credit text,
  add column image_license text,
  add column image_license_url text,
  add column image_source_url text;

update pedals
set
  image_url = null,
  asset_source = 'pending',
  image_credit = null,
  image_license = null,
  image_license_url = null,
  image_source_url = null;

alter table pedals
  alter column asset_source set default 'pending';

alter table pedals
  add constraint pedals_asset_source_check
    check (asset_source in ('pending', 'reference_photo', 'inventory_photo')),
  add constraint pedals_media_integrity_check
    check (
      (
        asset_source = 'pending'
        and image_url is null
        and image_credit is null
        and image_license is null
        and image_license_url is null
        and image_source_url is null
      )
      or (
        asset_source = 'inventory_photo'
        and image_url is not null
        and image_alt is not null
        and length(btrim(image_alt)) > 0
      )
      or (
        asset_source = 'reference_photo'
        and image_url is not null
        and image_alt is not null
        and length(btrim(image_alt)) > 0
        and image_credit is not null
        and length(btrim(image_credit)) > 0
        and image_license is not null
        and length(btrim(image_license)) > 0
        and image_license_url is not null
        and length(btrim(image_license_url)) > 0
        and image_source_url is not null
        and length(btrim(image_source_url)) > 0
      )
    );
