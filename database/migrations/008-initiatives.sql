-- =============================================================================
-- Mandaditoz — Iniciativas de zona (Conecta Valles): initiative,
-- initiative-membership, attraction y el componente initiative.partner
-- =============================================================================
-- Crea las tablas de los tres content-types nuevos y sus tablas satélite, más
-- la columna `source` de business_events (origen de la visita, para medirle a
-- los aliados lo que les llega desde la página de la iniciativa).
--
-- POR QUÉ ESTA MIGRACIÓN EXISTE: mismo caso que 004-city-posts.sql. Con
-- NODE_ENV=production `strapi start` no crea tablas ni columnas nuevas y aun
-- así marca el esquema como al día. Sin este archivo las tablas no aparecen
-- nunca en prod.
--
-- El DDL NO está escrito a mano: sale de
--   pg_dump -s -t initiatives -t 'initiatives_*' -t initiative_memberships
--     -t 'initiative_memberships_*' -t attractions -t 'attractions_*'
--     -t 'components_initiative_*'
-- contra la base local después de que `strapi develop` creó las tablas, para
-- que nombres de columna, constraint e índice sean exactamente los que Strapi
-- espera. Solo se le agregó idempotencia, `serial` en vez de la secuencia
-- aparte (lo que genera knex) y se quitaron los OWNER TO.
--
-- Las inversas `business.initiativeMemberships` y `city.initiatives` NO crean
-- columnas: viven en las tablas _lnk de abajo.
--
-- Lo único escrito a mano es el índice UNIQUE de unique_key (al final).
--
-- Un MigrationError ABORTA el arranque, así que el archivo es autosuficiente e
-- idempotente: en develop Strapi ya creó todo y los IF NOT EXISTS lo respetan.
-- =============================================================================

-- initiatives ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS initiatives (
  id                serial                         NOT NULL,
  document_id       character varying(255),
  name              character varying(255),
  slug              character varying(255),
  tagline           character varying(255),
  description       text,
  terms_text        text,
  terms_version     character varying(255),
  terms_updated_at  timestamp(6) without time zone,
  terms_hash        character varying(255),
  initiative_status character varying(255),
  created_at        timestamp(6) without time zone,
  updated_at        timestamp(6) without time zone,
  published_at      timestamp(6) without time zone,
  created_by_id     integer,
  updated_by_id     integer,
  locale            character varying(255),
  CONSTRAINT initiatives_pkey PRIMARY KEY (id),
  CONSTRAINT initiatives_created_by_id_fk FOREIGN KEY (created_by_id)
    REFERENCES admin_users(id) ON DELETE SET NULL,
  CONSTRAINT initiatives_updated_by_id_fk FOREIGN KEY (updated_by_id)
    REFERENCES admin_users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS initiatives_documents_idx
  ON initiatives (document_id, locale, published_at);
CREATE INDEX IF NOT EXISTS initiatives_created_by_id_fk ON initiatives (created_by_id);
CREATE INDEX IF NOT EXISTS initiatives_updated_by_id_fk ON initiatives (updated_by_id);

-- initiatives.cities (manyToMany, inversa privada city.initiatives) ----------
CREATE TABLE IF NOT EXISTS initiatives_cities_lnk (
  id             serial NOT NULL,
  initiative_id  integer,
  city_id        integer,
  city_ord       double precision,
  initiative_ord double precision,
  CONSTRAINT initiatives_cities_lnk_pkey PRIMARY KEY (id),
  CONSTRAINT initiatives_cities_lnk_uq UNIQUE (initiative_id, city_id),
  CONSTRAINT initiatives_cities_lnk_fk FOREIGN KEY (initiative_id)
    REFERENCES initiatives(id) ON DELETE CASCADE,
  CONSTRAINT initiatives_cities_lnk_ifk FOREIGN KEY (city_id)
    REFERENCES cities(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS initiatives_cities_lnk_fk   ON initiatives_cities_lnk (initiative_id);
CREATE INDEX IF NOT EXISTS initiatives_cities_lnk_ifk  ON initiatives_cities_lnk (city_id);
CREATE INDEX IF NOT EXISTS initiatives_cities_lnk_ofk  ON initiatives_cities_lnk (city_ord);
CREATE INDEX IF NOT EXISTS initiatives_cities_lnk_oifk ON initiatives_cities_lnk (initiative_ord);

-- Componentes de initiatives (partners, seo) ---------------------------------
-- Los media (logo, coverPhoto, logo del aliado) van por files_related_morphs.
CREATE TABLE IF NOT EXISTS initiatives_cmps (
  id             serial NOT NULL,
  entity_id      integer,
  cmp_id         integer,
  component_type character varying(255),
  field          character varying(255),
  "order"        double precision,
  CONSTRAINT initiatives_cmps_pkey PRIMARY KEY (id),
  CONSTRAINT initiatives_uq UNIQUE (entity_id, cmp_id, field, component_type),
  CONSTRAINT initiatives_entity_fk FOREIGN KEY (entity_id)
    REFERENCES initiatives(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS initiatives_entity_fk          ON initiatives_cmps (entity_id);
CREATE INDEX IF NOT EXISTS initiatives_component_type_idx ON initiatives_cmps (component_type);
CREATE INDEX IF NOT EXISTS initiatives_field_idx          ON initiatives_cmps (field);

-- Componente initiative.partner ----------------------------------------------
CREATE TABLE IF NOT EXISTS components_initiative_partners (
  id   serial NOT NULL,
  name character varying(255),
  url  character varying(255),
  role character varying(255),
  CONSTRAINT components_initiative_partners_pkey PRIMARY KEY (id)
);

-- initiative_memberships -----------------------------------------------------
CREATE TABLE IF NOT EXISTS initiative_memberships (
  id                     serial                         NOT NULL,
  document_id            character varying(255),
  membership_status      character varying(255),
  terms_version_accepted character varying(255),
  terms_hash_accepted    character varying(255),
  accepted_at            timestamp(6) without time zone,
  enrollment_source      character varying(255),
  consent_method         character varying(255),
  consent_at             timestamp(6) without time zone,
  consent_contact        character varying(255),
  consent_notes          text,
  unique_key             character varying(255),
  reviewed_at            timestamp(6) without time zone,
  review_note            text,
  withdrawn_at           timestamp(6) without time zone,
  created_at             timestamp(6) without time zone,
  updated_at             timestamp(6) without time zone,
  published_at           timestamp(6) without time zone,
  created_by_id          integer,
  updated_by_id          integer,
  locale                 character varying(255),
  CONSTRAINT initiative_memberships_pkey PRIMARY KEY (id),
  CONSTRAINT initiative_memberships_created_by_id_fk FOREIGN KEY (created_by_id)
    REFERENCES admin_users(id) ON DELETE SET NULL,
  CONSTRAINT initiative_memberships_updated_by_id_fk FOREIGN KEY (updated_by_id)
    REFERENCES admin_users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS initiative_memberships_documents_idx
  ON initiative_memberships (document_id, locale, published_at);
CREATE INDEX IF NOT EXISTS initiative_memberships_created_by_id_fk ON initiative_memberships (created_by_id);
CREATE INDEX IF NOT EXISTS initiative_memberships_updated_by_id_fk ON initiative_memberships (updated_by_id);

-- membership.business (manyToOne, inversa privada business.initiativeMemberships)
CREATE TABLE IF NOT EXISTS initiative_memberships_business_lnk (
  id                        serial NOT NULL,
  initiative_membership_id  integer,
  business_id               integer,
  initiative_membership_ord double precision,
  CONSTRAINT initiative_memberships_business_lnk_pkey PRIMARY KEY (id),
  CONSTRAINT initiative_memberships_business_lnk_uq UNIQUE (initiative_membership_id, business_id),
  CONSTRAINT initiative_memberships_business_lnk_fk FOREIGN KEY (initiative_membership_id)
    REFERENCES initiative_memberships(id) ON DELETE CASCADE,
  CONSTRAINT initiative_memberships_business_lnk_ifk FOREIGN KEY (business_id)
    REFERENCES businesses(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS initiative_memberships_business_lnk_fk   ON initiative_memberships_business_lnk (initiative_membership_id);
CREATE INDEX IF NOT EXISTS initiative_memberships_business_lnk_ifk  ON initiative_memberships_business_lnk (business_id);
CREATE INDEX IF NOT EXISTS initiative_memberships_business_lnk_oifk ON initiative_memberships_business_lnk (initiative_membership_ord);

-- membership.initiative (manyToOne unidireccional) ----------------------------
CREATE TABLE IF NOT EXISTS initiative_memberships_initiative_lnk (
  id                       serial NOT NULL,
  initiative_membership_id integer,
  initiative_id            integer,
  CONSTRAINT initiative_memberships_initiative_lnk_pkey PRIMARY KEY (id),
  CONSTRAINT initiative_memberships_initiative_lnk_uq UNIQUE (initiative_membership_id, initiative_id),
  CONSTRAINT initiative_memberships_initiative_lnk_fk FOREIGN KEY (initiative_membership_id)
    REFERENCES initiative_memberships(id) ON DELETE CASCADE,
  CONSTRAINT initiative_memberships_initiative_lnk_ifk FOREIGN KEY (initiative_id)
    REFERENCES initiatives(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS initiative_memberships_initiative_lnk_fk  ON initiative_memberships_initiative_lnk (initiative_membership_id);
CREATE INDEX IF NOT EXISTS initiative_memberships_initiative_lnk_ifk ON initiative_memberships_initiative_lnk (initiative_id);

-- membership.acceptedBy (manyToOne unidireccional a up_users) -----------------
CREATE TABLE IF NOT EXISTS initiative_memberships_accepted_by_lnk (
  id                       serial NOT NULL,
  initiative_membership_id integer,
  user_id                  integer,
  CONSTRAINT initiative_memberships_accepted_by_lnk_pkey PRIMARY KEY (id),
  CONSTRAINT initiative_memberships_accepted_by_lnk_uq UNIQUE (initiative_membership_id, user_id),
  CONSTRAINT initiative_memberships_accepted_by_lnk_fk FOREIGN KEY (initiative_membership_id)
    REFERENCES initiative_memberships(id) ON DELETE CASCADE,
  CONSTRAINT initiative_memberships_accepted_by_lnk_ifk FOREIGN KEY (user_id)
    REFERENCES up_users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS initiative_memberships_accepted_by_lnk_fk  ON initiative_memberships_accepted_by_lnk (initiative_membership_id);
CREATE INDEX IF NOT EXISTS initiative_memberships_accepted_by_lnk_ifk ON initiative_memberships_accepted_by_lnk (user_id);

-- attractions ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attractions (
  id                serial                         NOT NULL,
  document_id       character varying(255),
  name              character varying(255),
  slug              character varying(255),
  summary           character varying(255),
  description       text,
  address_text      character varying(255),
  map_embed_url     text,
  external_url      character varying(255),
  attraction_status character varying(255),
  featured_order    integer,
  created_at        timestamp(6) without time zone,
  updated_at        timestamp(6) without time zone,
  published_at      timestamp(6) without time zone,
  created_by_id     integer,
  updated_by_id     integer,
  locale            character varying(255),
  CONSTRAINT attractions_pkey PRIMARY KEY (id),
  CONSTRAINT attractions_created_by_id_fk FOREIGN KEY (created_by_id)
    REFERENCES admin_users(id) ON DELETE SET NULL,
  CONSTRAINT attractions_updated_by_id_fk FOREIGN KEY (updated_by_id)
    REFERENCES admin_users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS attractions_documents_idx
  ON attractions (document_id, locale, published_at);
CREATE INDEX IF NOT EXISTS attractions_created_by_id_fk ON attractions (created_by_id);
CREATE INDEX IF NOT EXISTS attractions_updated_by_id_fk ON attractions (updated_by_id);

-- attraction.city (manyToOne unidireccional: sin columna de orden inversa) ----
CREATE TABLE IF NOT EXISTS attractions_city_lnk (
  id            serial NOT NULL,
  attraction_id integer,
  city_id       integer,
  CONSTRAINT attractions_city_lnk_pkey PRIMARY KEY (id),
  CONSTRAINT attractions_city_lnk_uq UNIQUE (attraction_id, city_id),
  CONSTRAINT attractions_city_lnk_fk FOREIGN KEY (attraction_id)
    REFERENCES attractions(id) ON DELETE CASCADE,
  CONSTRAINT attractions_city_lnk_ifk FOREIGN KEY (city_id)
    REFERENCES cities(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS attractions_city_lnk_fk  ON attractions_city_lnk (attraction_id);
CREATE INDEX IF NOT EXISTS attractions_city_lnk_ifk ON attractions_city_lnk (city_id);

-- attraction.initiatives (manyToMany unidireccional) -------------------------
CREATE TABLE IF NOT EXISTS attractions_initiatives_lnk (
  id             serial NOT NULL,
  attraction_id  integer,
  initiative_id  integer,
  initiative_ord double precision,
  CONSTRAINT attractions_initiatives_lnk_pkey PRIMARY KEY (id),
  CONSTRAINT attractions_initiatives_lnk_uq UNIQUE (attraction_id, initiative_id),
  CONSTRAINT attractions_initiatives_lnk_fk FOREIGN KEY (attraction_id)
    REFERENCES attractions(id) ON DELETE CASCADE,
  CONSTRAINT attractions_initiatives_lnk_ifk FOREIGN KEY (initiative_id)
    REFERENCES initiatives(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS attractions_initiatives_lnk_fk  ON attractions_initiatives_lnk (attraction_id);
CREATE INDEX IF NOT EXISTS attractions_initiatives_lnk_ifk ON attractions_initiatives_lnk (initiative_id);
CREATE INDEX IF NOT EXISTS attractions_initiatives_lnk_ofk ON attractions_initiatives_lnk (initiative_ord);

-- Componentes de attractions (geo) -------------------------------------------
CREATE TABLE IF NOT EXISTS attractions_cmps (
  id             serial NOT NULL,
  entity_id      integer,
  cmp_id         integer,
  component_type character varying(255),
  field          character varying(255),
  "order"        double precision,
  CONSTRAINT attractions_cmps_pkey PRIMARY KEY (id),
  CONSTRAINT attractions_uq UNIQUE (entity_id, cmp_id, field, component_type),
  CONSTRAINT attractions_entity_fk FOREIGN KEY (entity_id)
    REFERENCES attractions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS attractions_entity_fk          ON attractions_cmps (entity_id);
CREATE INDEX IF NOT EXISTS attractions_component_type_idx ON attractions_cmps (component_type);
CREATE INDEX IF NOT EXISTS attractions_field_idx          ON attractions_cmps (field);

-- business_events.source -----------------------------------------------------
ALTER TABLE business_events ADD COLUMN IF NOT EXISTS source character varying(255);

-- Unicidad negocio + iniciativa (escrito a mano) -----------------------------
-- Strapi no tiene unique compuesto y las relaciones viven en tablas _lnk, así
-- que el lifecycle llena unique_key = '<businessId>:<initiativeId>' y este
-- índice es el candado real: de dos POST simultáneos solo uno inserta y la API
-- responde 409 al otro. Los NULL no chocan entre sí (filas viejas o a medias).
-- Sin CONCURRENTLY: Strapi corre cada migración dentro de una transacción.
CREATE UNIQUE INDEX IF NOT EXISTS idx_initiative_memberships_unique_key
  ON initiative_memberships (unique_key);
