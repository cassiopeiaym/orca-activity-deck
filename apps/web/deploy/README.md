# Orca Activity Deck web server

Extract the archive and run commands from the extracted folder. Use Node.js 24 or later. The demo runs on the loopback interface and uses synthetic Items.

1. Use OpenSSL to generate a local test certificate and create an account from Bash.

   ```sh
   node scripts/gen-cert.mjs 127.0.0.1 .certs
   umask 077
   read -rsp 'Owner password: ' owner_password
   printf '\n'
   ORCA_HASH_INPUT="$owner_password" node scripts/hash-password.mjs owner owner \
     | node -e 'let data = ""; process.stdin.on("data", chunk => data += chunk); process.stdin.on("end", () => console.log(JSON.stringify([JSON.parse(data)], null, 2)))' > users.json
   unset owner_password
   ```

2. Copy `.env.example` to `.env`.

3. Start the server.

   ```sh
   node --env-file=.env server.cjs
   ```

Open `https://127.0.0.1:8443` on the machine where the service is running. For the local test certificate, configure trust on the client before opening the browser. For remote access, set `ORCA_WEB_HOST` to the intended server interface, use a TLS certificate trusted by the clients for the actual hostname or IP, and configure the Orca connection through the owner account.

Store certificates, password settings, and Orca pairing data outside the release archive.
