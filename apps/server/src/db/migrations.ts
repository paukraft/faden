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
]
