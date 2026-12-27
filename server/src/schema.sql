-- Схема базы данных игры. Описание — docs/DESIGN.md, раздел 10.
-- Деньги хранятся в целых тенге.

create table if not exists game (
  id          int primary key default 1 check (id = 1), -- всегда одна запись
  day         int not null default 1,
  stage       text not null default 'kiosk' check (stage in ('kiosk', 'shop', 'network')),
  cash        int not null,              -- касса бизнеса
  owner_cash  int not null default 0,    -- деньги, которые игрок забрал себе
  rng_state   bigint not null            -- состояние генератора случайных чисел
);

create table if not exists products (
  id            serial primary key,
  code          text not null unique,
  name          text not null,
  emoji         text not null,
  buy_price     int not null check (buy_price > 0),
  sell_price    int not null check (sell_price > 0),
  unlock_stage  text not null,
  popularity    int not null check (popularity > 0)
);

create table if not exists stores (
  id              serial primary key,
  name            text not null,
  kind            text not null check (kind in ('kiosk', 'shop')),
  rent            int not null,
  capacity        int not null,          -- максимум штук каждого товара
  base_customers  int not null,
  reputation      double precision not null,
  opened_day      int not null
);

create table if not exists stock (
  store_id    int not null references stores(id),
  product_id  int not null references products(id),
  qty         int not null default 0 check (qty >= 0), -- остаток не может быть отрицательным
  primary key (store_id, product_id)
);

-- Журнал операций: любое изменение денег или остатков.
create table if not exists operations (
  id            bigserial primary key,
  day           int not null,
  store_id      int references stores(id),
  type          text not null check (type in ('purchase', 'delivery_fee', 'sale', 'rent', 'store_open', 'withdrawal')),
  source        text not null check (source in ('manual', 'auto', 'sim')),
  amount        int not null,            -- изменение кассы бизнеса (+ приход, − расход)
  owner_amount  int not null default 0,  -- изменение кармана владельца
  cash_after    int not null,            -- касса после операции
  note          text not null default '',
  created_at    timestamptz not null default now()
);
create index if not exists operations_day_idx on operations (day);
create index if not exists operations_store_idx on operations (store_id);

-- Строки операции: какие товары и сколько.
create table if not exists operation_items (
  id            bigserial primary key,
  operation_id  bigint not null references operations(id) on delete cascade,
  product_id    int not null references products(id),
  qty_change    int not null,            -- + приход на склад, − расход
  unit_price    int not null,
  amount        int not null
);
create index if not exists operation_items_op_idx on operation_items (operation_id);

create table if not exists automation_rules (
  id          serial primary key,
  store_id    int not null references stores(id),
  product_id  int not null references products(id),
  threshold   int not null check (threshold >= 0),
  mode        text not null check (mode in ('fixed', 'forecast')),
  order_qty   int not null default 0,    -- для mode = fixed
  cover_days  int not null default 3,    -- для mode = forecast
  enabled     boolean not null default true,
  created_day int not null
);

create table if not exists automation_events (
  id            bigserial primary key,
  day           int not null,
  rule_id       int references automation_rules(id) on delete set null,
  store_id      int not null references stores(id),
  product_id    int not null references products(id),
  status        text not null check (status in ('ordered', 'partial', 'no_money', 'no_space')),
  operation_id  bigint references operations(id),
  message       text not null
);

-- Прогноз спроса (адаптация): сколько штук в день ожидается.
create table if not exists demand_forecast (
  store_id    int not null references stores(id),
  product_id  int not null references products(id),
  value       double precision not null,
  primary key (store_id, product_id)
);

-- Журнал изменений параметров адаптации.
create table if not exists adaptation_log (
  id          bigserial primary key,
  day         int not null,
  param       text not null check (param in ('forecast', 'reputation', 'reset')),
  store_id    int references stores(id),
  product_id  int references products(id),
  old_value   double precision,
  new_value   double precision,
  reason      text not null
);

-- Итоги дня по магазину.
create table if not exists daily_stats (
  day           int not null,
  store_id      int not null references stores(id),
  customers     int not null,
  served        int not null,            -- получили всё, что хотели
  sold_units    int not null,
  lost_units    int not null,            -- хотели купить, но товара не было
  revenue       int not null,
  primary key (day, store_id)
);
