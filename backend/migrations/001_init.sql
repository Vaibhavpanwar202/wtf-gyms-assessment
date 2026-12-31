CREATE TABLE gyms (
  id   text PRIMARY KEY,
  name text NOT NULL
);

CREATE TABLE members (
  id       text PRIMARY KEY,
  name     text NOT NULL,
  plan_end date NOT NULL            -- last valid day, India time
);

CREATE TABLE slots (
  id        text PRIMARY KEY,
  gym_id    text NOT NULL REFERENCES gyms(id),
  title     text NOT NULL,
  starts_at timestamptz NOT NULL,
  capacity  integer NOT NULL CHECK (capacity > 0)
);
CREATE INDEX slots_gym_start ON slots (gym_id, starts_at);

CREATE TABLE bookings (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slot_id           text NOT NULL REFERENCES slots(id),
  member_id         text NOT NULL REFERENCES members(id),
  status            text NOT NULL CHECK (status IN ('CONFIRMED','WAITLISTED','CANCELLED','CHECKED_IN','NO_SHOW')),
  waitlist_position integer CHECK (waitlist_position > 0),
  checked_in_at     timestamptz,
  created_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((status = 'WAITLISTED') = (waitlist_position IS NOT NULL)),
  CHECK (status <> 'CHECKED_IN' OR checked_in_at IS NOT NULL),
  -- Deferrable so the queue can be shifted up in one statement.
  CONSTRAINT waitlist_position_unique
    EXCLUDE USING btree (slot_id WITH =, waitlist_position WITH =)
    WHERE (status = 'WAITLISTED') DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX one_active_booking ON bookings (slot_id, member_id)
  WHERE status IN ('CONFIRMED','WAITLISTED','CHECKED_IN');
CREATE INDEX bookings_member ON bookings (member_id);
CREATE INDEX bookings_slot_status ON bookings (slot_id, status);

CREATE TABLE idempotency_keys (
  member_id       text NOT NULL REFERENCES members(id),
  key             text NOT NULL,
  slot_id         text NOT NULL,
  response_status integer,
  response_body   jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, key)
);

CREATE TABLE app_meta (
  key   text PRIMARY KEY,
  value timestamptz NOT NULL DEFAULT now()
);
