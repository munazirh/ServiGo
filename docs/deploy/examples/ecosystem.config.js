const path = require("node:path");

module.exports = {
  apps: [
    {
      name: "servigo-backend",
      cwd: path.resolve(__dirname, "../../../backend"),
      script: "index.js",
      instances: 1, // Set "max" behind external Redis/rate-limit store in multi-core cluster
      exec_mode: "fork",
      env: {
        NODE_ENV: "production",
        PORT: 5000,
        LOG_LEVEL: "info",
        UV_THREADPOOL_SIZE: "16",
      },
      autorestart: true,
      max_restarts: 10,
      restart_delay: 3000,
      max_memory_restart: "512M",
      kill_timeout: 10000,
      listen_timeout: 5000,
      log_date_format: "YYYY-MM-DD HH:mm:ss Z",
      error_file: "./logs/err.log",
      out_file: "./logs/out.log",
      merge_logs: true,
      time: true,
    },
  ],
};
