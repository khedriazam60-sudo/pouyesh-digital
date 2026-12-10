-- Gerdoo Cloud PostgreSQL bootstrap for POUYESH.
-- Apply only to the new Gerdoo database after DATABASE_URL is configured.
-- This creates schema only. It does NOT copy production rows, credentials, or payment-card data.
-- Keep the existing Supabase project online until migration validation and cutover are complete.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.pouyesh_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT '',
  discipline text NOT NULL DEFAULT '',
  cover_image_url text,
  preview_path text,
  price_pdf_toman bigint NOT NULL DEFAULT 0 CHECK (price_pdf_toman >= 0),
  price_docx_toman bigint NOT NULL DEFAULT 0 CHECK (price_docx_toman >= 0),
  price_pptx_toman bigint NOT NULL DEFAULT 0 CHECK (price_pptx_toman >= 0),
  is_published boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pouyesh_product_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.pouyesh_products(id) ON DELETE CASCADE,
  format text NOT NULL CHECK (format IN ('pdf','docx','pptx')),
  storage_path text NOT NULL,
  file_name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pouyesh_product_files_product_format_key UNIQUE(product_id, format)
);

CREATE TABLE IF NOT EXISTS public.pouyesh_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE,
  customer_name text NOT NULL,
  phone text NOT NULL,
  email text,
  product_id uuid NOT NULL REFERENCES public.pouyesh_products(id),
  product_title text NOT NULL,
  format text NOT NULL CHECK (format IN ('pdf','docx','pptx')),
  amount_toman bigint NOT NULL CHECK (amount_toman > 0),
  payment_status text NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending','paid','rejected','delivered')),
  payment_reference text,
  receipt_path text,
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pouyesh_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  summary text NOT NULL DEFAULT '',
  source_name text NOT NULL,
  source_url text NOT NULL,
  registration_url text NOT NULL UNIQUE,
  published_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  category text NOT NULL DEFAULT 'اطلاعیه عمومی',
  status text NOT NULL DEFAULT 'پیش‌نویس',
  review_required boolean NOT NULL DEFAULT true,
  deadline_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.traffic_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id uuid NOT NULL UNIQUE,
  event_type text NOT NULL CHECK (event_type IN ('page_view','contact_click')),
  page_path text NOT NULL CHECK (length(page_path) <= 500),
  referrer_host text,
  utm_source text,
  utm_campaign text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pouyesh_bale_outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  announcement_id uuid NOT NULL UNIQUE REFERENCES public.pouyesh_announcements(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','sending','sent','skipped','failed')),
  attempts integer NOT NULL DEFAULT 0,
  bale_message_id bigint,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Sensitive payment data is intentionally NOT seeded by this migration.
-- Populate through a trusted server-side setup step only, never from browser code.
CREATE TABLE IF NOT EXISTS public.pouyesh_payment_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  card_number text NOT NULL CHECK (card_number ~ '^[0-9]{16}$'),
  card_holder text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pouyesh_bale_admins (
  chat_id text PRIMARY KEY,
  role text NOT NULL DEFAULT 'owner' CHECK (role IN ('owner','admin')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pouyesh_products_published_sort_idx
  ON public.pouyesh_products(is_published, sort_order, created_at DESC);
CREATE INDEX IF NOT EXISTS pouyesh_product_files_lookup_idx
  ON public.pouyesh_product_files(product_id, format, is_active);
CREATE INDEX IF NOT EXISTS pouyesh_orders_status_created_idx
  ON public.pouyesh_orders(payment_status, created_at DESC);
CREATE INDEX IF NOT EXISTS pouyesh_orders_phone_idx
  ON public.pouyesh_orders(phone);
CREATE INDEX IF NOT EXISTS pouyesh_announcements_public_idx
  ON public.pouyesh_announcements(is_active, review_required, published_at DESC);
CREATE INDEX IF NOT EXISTS traffic_events_created_idx
  ON public.traffic_events(created_at DESC);
CREATE INDEX IF NOT EXISTS pouyesh_bale_outbox_status_idx
  ON public.pouyesh_bale_outbox(status, created_at);

COMMENT ON TABLE public.pouyesh_payment_settings IS
  'Private payment configuration. Never expose through public API or frontend.';
COMMENT ON TABLE public.pouyesh_bale_admins IS
  'Private allowlist of authorized Bale administrator chat IDs.';
