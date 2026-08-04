/**
 * Forward-only migrations. Each entry runs once, in order, inside a
 * transaction; `user_version` tracks how far we have got.
 */
export const migrations: { name: string; sql: string }[] = [
  {
    name: "001-core",
    sql: /* sql */ `
      CREATE TABLE workspace (
        id          TEXT PRIMARY KEY,
        dir         TEXT NOT NULL UNIQUE,
        title       TEXT NOT NULL,
        created_at  TEXT NOT NULL
      );

      CREATE TABLE lesson_plan (
        id           TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
        slug         TEXT NOT NULL,
        title        TEXT NOT NULL,
        stage        TEXT,
        status       TEXT NOT NULL DEFAULT 'planned',
        points       TEXT NOT NULL,
        checks       TEXT NOT NULL,
        created_at   TEXT NOT NULL,
        UNIQUE (workspace_id, slug)
      );

      -- One forever-thread per topic. Outlives any number of Pi sessions;
      -- pi_session_path points at whichever one currently backs it.
      CREATE TABLE thread (
        id                TEXT PRIMARY KEY,
        workspace_id      TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
        title             TEXT NOT NULL,
        current_lesson_id TEXT REFERENCES lesson_plan(id) ON DELETE SET NULL,
        pointer_index     INTEGER NOT NULL DEFAULT 0,
        pi_session_path   TEXT,
        last_seq          INTEGER NOT NULL DEFAULT 0,
        created_at        TEXT NOT NULL,
        updated_at        TEXT NOT NULL
      );
      CREATE INDEX thread_workspace ON thread(workspace_id);

      CREATE TABLE message (
        id         TEXT PRIMARY KEY,
        thread_id  TEXT NOT NULL REFERENCES thread(id) ON DELETE CASCADE,
        ordinal    INTEGER NOT NULL,
        role       TEXT NOT NULL,
        kind       TEXT,
        status     TEXT NOT NULL,
        lesson_id  TEXT,
        point_id   TEXT,
        content    TEXT NOT NULL DEFAULT '',
        thinking   TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (thread_id, ordinal)
      );

      -- The durable append-only record and the wire format in one. seq is a
      -- global AUTOINCREMENT: still monotonic per thread, and gives a total
      -- order across threads for free.
      CREATE TABLE event (
        seq        INTEGER PRIMARY KEY AUTOINCREMENT,
        thread_id  TEXT NOT NULL REFERENCES thread(id) ON DELETE CASCADE,
        type       TEXT NOT NULL,
        payload    TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX event_thread_seq ON event(thread_id, seq);

      CREATE TABLE artifact (
        id              TEXT PRIMARY KEY,
        thread_id       TEXT NOT NULL REFERENCES thread(id) ON DELETE CASCADE,
        slug            TEXT NOT NULL,
        title           TEXT NOT NULL,
        current_version INTEGER NOT NULL DEFAULT 0,
        created_at      TEXT NOT NULL,
        UNIQUE (thread_id, slug)
      );

      -- Append-only. message_id is what lets an older message reopen the
      -- artifact as it was at that point in the conversation.
      CREATE TABLE artifact_version (
        artifact_id TEXT NOT NULL REFERENCES artifact(id) ON DELETE CASCADE,
        version     INTEGER NOT NULL,
        message_id  TEXT,
        change_note TEXT,
        created_at  TEXT NOT NULL,
        PRIMARY KEY (artifact_id, version)
      );

      CREATE TABLE check_result (
        id         TEXT PRIMARY KEY,
        thread_id  TEXT NOT NULL REFERENCES thread(id) ON DELETE CASCADE,
        lesson_id  TEXT,
        check_ref  TEXT NOT NULL,
        verdict    TEXT NOT NULL,
        score      REAL NOT NULL,
        notes      TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX check_result_thread ON check_result(thread_id, created_at);

      -- Recurring slips to re-check later. hits accumulates so a repeat
      -- offender surfaces by counter rather than by the tutor noticing.
      CREATE TABLE watch_item (
        id           TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
        skill        TEXT NOT NULL,
        note         TEXT NOT NULL,
        status       TEXT NOT NULL DEFAULT 'open',
        hits         INTEGER NOT NULL DEFAULT 1,
        last_seen_at TEXT NOT NULL,
        created_at   TEXT NOT NULL,
        UNIQUE (workspace_id, skill)
      );
    `,
  },
  {
    name: "002-message-fts",
    sql: /* sql */ `
      -- Backs search_history: the agent retrieves older turns on demand
      -- instead of us pre-summarising the whole thread into context.
      CREATE VIRTUAL TABLE message_fts USING fts5(
        content,
        message_id UNINDEXED,
        thread_id  UNINDEXED,
        tokenize = 'porter unicode61'
      );

      CREATE TRIGGER message_fts_insert AFTER INSERT ON message BEGIN
        INSERT INTO message_fts (content, message_id, thread_id)
        VALUES (new.content, new.id, new.thread_id);
      END;

      CREATE TRIGGER message_fts_update AFTER UPDATE OF content ON message BEGIN
        UPDATE message_fts SET content = new.content WHERE message_id = new.id;
      END;

      CREATE TRIGGER message_fts_delete AFTER DELETE ON message BEGIN
        DELETE FROM message_fts WHERE message_id = old.id;
      END;
    `,
  },
  {
    // Append only — the array order is the execution order, and `user_version`
    // counts how many have run. Inserting above an applied migration would make
    // an existing database re-run the wrong one.
    name: "003-turn-grouping",
    sql: /* sql */ `
      -- One prompt can produce several assistant messages: Pi emits one per
      -- tool-call round and then one for the prose. Grouping by turn lets the UI
      -- render a turn as a unit, and lets an artifact resolve from any message of
      -- the turn that produced it. Without this, scrolling to the prose finds no
      -- artifact, because the tool ran during a different (empty) message.
      ALTER TABLE message ADD COLUMN turn_id TEXT;
      ALTER TABLE artifact_version ADD COLUMN turn_id TEXT;
      CREATE INDEX message_turn ON message(turn_id);
      CREATE INDEX artifact_version_turn ON artifact_version(turn_id);
    `,
  },
  {
    name: "004-navigation",
    sql: /* sql */ `
      -- A turn needs a name before it can appear in a table of contents. Points
      -- have one in the lesson plan; a tangent has nothing, and the learner's
      -- own question is a paragraph. The tutor supplies it via advance().
      ALTER TABLE message ADD COLUMN label TEXT;

      -- Titles for lessons not yet written. Planning a lesson just before
      -- teaching it is what keeps it aimed at the learner you have now, but a
      -- course with no visible horizon reads as an endless drip.
      ALTER TABLE workspace ADD COLUMN roadmap TEXT NOT NULL DEFAULT '[]';

      -- Model choice sits in the composer, so the thread has to remember the
      -- last one across a reload.
      ALTER TABLE thread ADD COLUMN model TEXT;
      ALTER TABLE thread ADD COLUMN reasoning TEXT;

      -- topic is the artifacts-app directory this belongs to; storing it makes
      -- a version's route derivable without re-deriving it from the workspace
      -- path every time. hint is what to *do* with the artifact, as opposed to
      -- change_note, which is what changed.
      ALTER TABLE artifact ADD COLUMN topic TEXT NOT NULL DEFAULT '';
      ALTER TABLE artifact ADD COLUMN hint TEXT;
    `,
  },
  {
    name: "005-artifact-showings",
    sql: /* sql */ `
      -- Which artifact a turn puts in the panel, as opposed to which turn wrote
      -- a version. Publishing shows it, but a later turn that keeps teaching
      -- with the same figure should show it too — without a rival version whose
      -- only change is that it exists. One artifact per turn: the panel has one
      -- slot, and picking between two would be the reader's job.
      CREATE TABLE artifact_showing (
        turn_id     TEXT PRIMARY KEY,
        artifact_id TEXT NOT NULL REFERENCES artifact(id) ON DELETE CASCADE,
        version     INTEGER NOT NULL,
        created_at  TEXT NOT NULL
      );
      CREATE INDEX artifact_showing_artifact ON artifact_showing(artifact_id);

      -- Until now the authoring turn was the showing, so every existing
      -- version is one. Ascending, so a turn that published twice keeps its
      -- latest — the same rule the live path follows.
      INSERT OR REPLACE INTO artifact_showing (turn_id, artifact_id, version, created_at)
        SELECT turn_id, artifact_id, version, created_at
          FROM artifact_version
         WHERE turn_id IS NOT NULL
         ORDER BY version;
    `,
  },
  {
    name: "006-attachments",
    sql: /* sql */ `
      -- Files the learner sends with a message. The bytes live in the
      -- workspace directory — path is relative to it — so the tutor can open
      -- one with the same file tools it uses for the markdown, and the file
      -- survives this database.
      --
      -- message_id is null between the upload and the send that claims it,
      -- which is also what stops the same upload being spent twice.
      CREATE TABLE attachment (
        id         TEXT PRIMARY KEY,
        thread_id  TEXT NOT NULL REFERENCES thread(id) ON DELETE CASCADE,
        message_id TEXT REFERENCES message(id) ON DELETE CASCADE,
        name       TEXT NOT NULL,
        mime_type  TEXT NOT NULL,
        size       INTEGER NOT NULL,
        path       TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX attachment_message ON attachment(message_id);
    `,
  },
  {
    name: "007-preferences",
    sql: /* sql */ `
      -- The handful of settings that are this app's rather than Pi's: which
      -- providers are in play, and what a turn runs on when nobody has said.
      -- Key-value because there are three of them, they are always read
      -- together, and a column per setting would be a migration per setting.
      CREATE TABLE preference (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `,
  },
  {
    name: "008-sources",
    sql: /* sql */ `
      -- Pages a turn taught from, shown as pills under its prose. Bound to the
      -- turn rather than the message for the same reason an artifact is: the
      -- tool runs in a tool-call message nobody sees.
      --
      -- The url is the identity, so citing the same page twice in one turn is
      -- one pill rather than two.
      CREATE TABLE source (
        thread_id  TEXT NOT NULL REFERENCES thread(id) ON DELETE CASCADE,
        turn_id    TEXT NOT NULL,
        url        TEXT NOT NULL,
        title      TEXT NOT NULL,
        host       TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (turn_id, url)
      );
      CREATE INDEX source_thread ON source(thread_id);
    `,
  },
  {
    name: "009-topic-description",
    sql: /* sql */ `
      -- The line under a topic's name, in the list and at the head of the
      -- conversation. Written with the title by name_topic and empty until
      -- then, which is the same thing the title being a stand-in says.
      ALTER TABLE workspace ADD COLUMN description TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    name: "010-topic-category",
    sql: /* sql */ `
      -- The shelf a topic sits on, so a list of courses can be marked and
      -- grouped by subject. Written by name_topic alongside the title, so ''
      -- is unfiled — the same thing the empty description says.
      --
      -- Text rather than a lookup table: the set is a closed one in the
      -- contracts, and a table of twelve rows nothing references by id would
      -- be a join to fetch a word we already have.
      ALTER TABLE workspace ADD COLUMN category TEXT NOT NULL DEFAULT '';
    `,
  },
  {
    name: "011-topic-archived",
    sql: /* sql */ `
      -- Put away by the learner: out of the lists that are about what they are
      -- working on, still whole everywhere else. Nullable timestamp rather than
      -- a flag — a shelf of filed courses has to be ordered by something, and
      -- when it was filed is the only date that means anything there.
      --
      -- On the workspace rather than the thread: a topic is a workspace and its
      -- one forever-thread, and it is the subject that gets put away, not the
      -- conversation about it.
      ALTER TABLE workspace ADD COLUMN archived_at TEXT;
    `,
  },
  {
    name: "012-usage",
    sql: /* sql */ `
      -- What a turn cost, as the provider counted it.
      --
      -- Recorded because it was otherwise unknowable: Pi tracks tokens and cost
      -- per session and this app read neither, so the only way to answer "what
      -- does a course cost" was to parse Pi's session JSONL by hand. A number
      -- nobody can see is a number nobody can manage.
      --
      -- A row per turn per agent rather than a running total on the thread: the
      -- interesting questions are all breakdowns — which turns were expensive,
      -- how much of a course went on building figures, what a roll actually
      -- saved — and a counter answers none of them.
      --
      -- cache_read is kept apart from input because they are priced an order of
      -- magnitude apart, and the ratio between them is the single most useful
      -- diagnostic here: a session whose cache reads collapse has had its
      -- prefix broken, and the bill says so long before anything else does.
      CREATE TABLE usage (
        id          TEXT PRIMARY KEY,
        thread_id   TEXT NOT NULL REFERENCES thread(id) ON DELETE CASCADE,
        -- Null for spend that belongs to the thread but not to any one turn.
        turn_id     TEXT,
        -- 'tutor' or 'builder'. Splitting them is the whole point of having
        -- moved artifact building into a session of its own.
        agent       TEXT NOT NULL,
        input       INTEGER NOT NULL,
        output      INTEGER NOT NULL,
        cache_read  INTEGER NOT NULL,
        cache_write INTEGER NOT NULL,
        -- The provider's own figure, in dollars. Zero on a subscription that
        -- reports none, which is honest: it is what was billed, not an estimate.
        cost        REAL NOT NULL,
        created_at  TEXT NOT NULL
      );
      CREATE INDEX usage_thread ON usage(thread_id);
    `,
  },
  {
    name: "013-usage-model",
    sql: /* sql */ `
      -- Which model spent it, as "provider/id".
      --
      -- The provider is the half that answers a question nobody could ask
      -- before: what a course costs depends far more on who taught it than on
      -- what it was about, and switching model mid-course is a thing this app
      -- invites in the composer. Kept as the driver's own spec string rather
      -- than split in two, because that string is what the picker sets, what
      -- the thread remembers, and what a reader would recognise.
      --
      -- Null for rows written before this column existed, which is honest: they
      -- were spent by something, and it is no longer knowable which.
      ALTER TABLE usage ADD COLUMN model TEXT;

      -- Reading by day is the other question this table now answers, and every
      -- one of those queries is a range scan over a column with no index.
      CREATE INDEX usage_created ON usage(created_at);
    `,
  },
]
