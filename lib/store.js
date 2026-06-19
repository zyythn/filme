const fs = require("fs/promises");
const path = require("path");
const { createClient } = require("@supabase/supabase-js");

const DATA_FILE = path.join(process.cwd(), "data", "app-data.json");

class JsonStore {
  async ensureFile() {
    await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
    try {
      await fs.access(DATA_FILE);
    } catch (error) {
      await fs.writeFile(
        DATA_FILE,
        JSON.stringify({ templates: [], packages: [], settings: {}, sessions: [], payments: [] }, null, 2)
      );
    }
  }

  async getState() {
    await this.ensureFile();
    const raw = await fs.readFile(DATA_FILE, "utf8");
    return JSON.parse(raw);
  }

  async saveState(state) {
    await this.ensureFile();
    await fs.writeFile(DATA_FILE, JSON.stringify(state, null, 2));
  }
}

class SupabaseStore {
  constructor() {
    this.client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  }

  async getState() {
    const [templates, packages, settings, sessions, payments] = await Promise.all([
      this.client.from("templates").select("*").order("created_at"),
      this.client.from("packages").select("*").order("created_at"),
      this.client.from("settings").select("*").limit(1).maybeSingle(),
      this.client.from("sessions").select("*").order("created_at", { ascending: false }),
      this.client.from("payments").select("*").order("created_at", { ascending: false })
    ]);

    return {
      templates: (templates.data || []).map(fromSnake),
      packages: (packages.data || []).map(fromSnake),
      settings: fromSnake(settings.data || {}),
      sessions: (sessions.data || []).map(fromSnake),
      payments: (payments.data || []).map(fromSnake)
    };
  }

  async saveState(state) {
    await upsert(this.client, "templates", state.templates);
    await upsert(this.client, "packages", state.packages);
    await upsert(this.client, "sessions", state.sessions);
    await upsert(this.client, "payments", state.payments);
    if (state.settings) {
      await this.client.from("settings").upsert([toSnake({ id: "app-settings", ...state.settings })]);
    }
  }
}

async function upsert(client, table, records) {
  if (!records?.length) {
    return;
  }
  await client.from(table).upsert(records.map(toSnake));
}

function toSnake(record) {
  return Object.fromEntries(
    Object.entries(record || {}).map(([key, value]) => [key.replace(/[A-Z]/g, (char) => `_${char.toLowerCase()}`), value])
  );
}

function fromSnake(record) {
  return Object.fromEntries(
    Object.entries(record || {}).map(([key, value]) => [key.replace(/_([a-z])/g, (_, char) => char.toUpperCase()), value])
  );
}

function createStore() {
  if (process.env.STORAGE_MODE === "supabase" && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return new SupabaseStore();
  }
  return new JsonStore();
}

module.exports = {
  createStore
};
