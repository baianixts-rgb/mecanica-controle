require("dotenv").config();

const express = require("express");
const session = require("express-session");
const { Pool } = require("pg");
const PgSession = require("connect-pg-simple")(session);

const app = express();
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes("railway")
    ? { rejectUnauthorized: false }
    : false
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static("public"));
app.use(session({
  store: new PgSession({
    pool,
    createTableIfMissing: true
  }),
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 1000 * 60 * 60 * 8
  }
}));

async function iniciarBanco() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS membros (
      id SERIAL PRIMARY KEY,
      nome TEXT NOT NULL,
      discord_id TEXT NOT NULL,
      cargo TEXT,
      data_entrada DATE NOT NULL,
      ativo BOOLEAN DEFAULT TRUE
    );

    CREATE TABLE IF NOT EXISTS saidas (
      id SERIAL PRIMARY KEY,
      nome TEXT NOT NULL,
      discord_id TEXT NOT NULL,
      data_saida DATE NOT NULL,
      motivo TEXT NOT NULL
    );
  `);
}

function proteger(req, res, next) {
  if (!req.session.admin) {
    return res.status(401).json({ erro: "Faça login primeiro." });
  }
  next();
}

app.post("/api/login", (req, res) => {
  const { usuario, senha } = req.body;

  if (
    usuario?.toLowerCase() === "kevinskiy" &&
    senha === process.env.ADMIN_PASSWORD
  ) {
    req.session.admin = true;
    return res.json({ sucesso: true });
  }

  res.status(401).json({ erro: "Usuário ou senha incorretos." });
});

app.post("/api/logout", (req, res) => {
  req.session.destroy(() => res.json({ sucesso: true }));
});

app.get("/api/membros", proteger, async (req, res) => {
  const resultado = await pool.query(
    "SELECT * FROM membros WHERE ativo = TRUE ORDER BY id DESC"
  );
  res.json(resultado.rows);
});

app.post("/api/membros", proteger, async (req, res) => {
  const { nome, discord_id, cargo, data_entrada } = req.body;

  if (!nome || !discord_id || !data_entrada) {
    return res.status(400).json({ erro: "Preencha os campos obrigatórios." });
  }

  const resultado = await pool.query(
    `INSERT INTO membros (nome, discord_id, cargo, data_entrada)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [nome, discord_id, cargo || "", data_entrada]
  );

  res.json(resultado.rows[0]);
});

app.post("/api/membros/:id/saida", proteger, async (req, res) => {
  const { motivo, data_saida } = req.body;

  if (!motivo || !data_saida) {
    return res.status(400).json({ erro: "Informe data e motivo." });
  }

  const membro = await pool.query(
    "SELECT * FROM membros WHERE id = $1 AND ativo = TRUE",
    [req.params.id]
  );

  if (!membro.rows.length) {
    return res.status(404).json({ erro: "Membro não encontrado." });
  }

  const m = membro.rows[0];

  await pool.query(
    `INSERT INTO saidas (nome, discord_id, data_saida, motivo)
     VALUES ($1, $2, $3, $4)`,
    [m.nome, m.discord_id, data_saida, motivo]
  );

  await pool.query(
    "UPDATE membros SET ativo = FALSE WHERE id = $1",
    [req.params.id]
  );

  res.json({ sucesso: true });
});

app.get("/api/saidas", proteger, async (req, res) => {
  const resultado = await pool.query(
    "SELECT * FROM saidas ORDER BY id DESC"
  );
  res.json(resultado.rows);
});

const PORT = process.env.PORT || 3000;

iniciarBanco()
  .then(() => {
    app.listen(PORT, () => console.log("Painel iniciado na porta " + PORT));
  })
  .catch((erro) => {
    console.error("Erro ao iniciar banco:", erro);
    process.exit(1);
  });
