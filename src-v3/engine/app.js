(function() {
    "use strict";

    const _decode = (arr) => {
      if (!arr || !Array.isArray(arr) || arr.length === 0) return "";
      return arr.map(s => s.charAt(0)).join("").split("").reverse().join("");
    };

    /* ENCRYPTED_VAULT_INJECTION */

    let _obfDict = null;
    let _secureAssetsMap = null;
    let _cardData = null;

    const MAX_PWD_ATTEMPTS = 5;
    const BASE_LOCKOUT_SECONDS = 60;
    const GATE_LOCK_KEY = "pf_gate_lock_v1";

    let memLockState = { failCount: 0, lockUntil: 0, lockLevel: 0 };
    let lockCountdownTimer = null;

    function readLockState() {
      let merged = { ...memLockState };
      const storages = [];
      try { if (window.sessionStorage) storages.push(window.sessionStorage); } catch (e) {}
      try { if (window.localStorage) storages.push(window.localStorage); } catch (e) {}

      for (const store of storages) {
        try {
          const raw = store.getItem(GATE_LOCK_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") {
              merged.failCount = Math.max(merged.failCount, Number(parsed.failCount) || 0);
              merged.lockUntil = Math.max(merged.lockUntil, Number(parsed.lockUntil) || 0);
              merged.lockLevel = Math.max(merged.lockLevel, Number(parsed.lockLevel) || 0);
            }
          }
        } catch (e) {}
      }

      memLockState = { ...merged };
      return merged;
    }

    function writeLockState(state) {
      memLockState = {
        failCount: Number(state.failCount) || 0,
        lockUntil: Number(state.lockUntil) || 0,
        lockLevel: Number(state.lockLevel) || 0
      };
      const serialized = JSON.stringify(memLockState);
      try { if (window.sessionStorage) window.sessionStorage.setItem(GATE_LOCK_KEY, serialized); } catch (e) {}
      try { if (window.localStorage) window.localStorage.setItem(GATE_LOCK_KEY, serialized); } catch (e) {}
    }

    function clearLockState() {
      memLockState = { failCount: 0, lockUntil: 0, lockLevel: 0 };
      if (lockCountdownTimer) {
        clearInterval(lockCountdownTimer);
        lockCountdownTimer = null;
      }
      try { if (window.sessionStorage) window.sessionStorage.removeItem(GATE_LOCK_KEY); } catch (e) {}
      try { if (window.localStorage) window.localStorage.removeItem(GATE_LOCK_KEY); } catch (e) {}
    }

    function formatRemainingSeconds(sec) {
      const m = Math.floor(sec / 60);
      const s = sec % 60;
      return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
    }

    function setGateControlsDisabled(disabled) {
      const pwdInput = document.getElementById("gatePasswordInput");
      const btnEnter = document.getElementById("btnEnterGate");
      if (pwdInput) {
        pwdInput.disabled = disabled;
        if (disabled) pwdInput.value = "";
      }
      if (btnEnter) btnEnter.disabled = disabled;
    }

    function syncGateLockState() {
      const state = readLockState();
      const errMsg = document.getElementById("gateErrorMsg");
      const now = Date.now();

      if (state.lockUntil > now) {
        setGateControlsDisabled(true);
        const updateTimerUI = () => {
          const remainingMs = readLockState().lockUntil - Date.now();
          if (remainingMs <= 0) {
            if (lockCountdownTimer) {
              clearInterval(lockCountdownTimer);
              lockCountdownTimer = null;
            }
            setGateControlsDisabled(false);
            if (errMsg) {
              errMsg.textContent = "";
              errMsg.style.display = "none";
            }
            const pwdInput = document.getElementById("gatePasswordInput");
            if (pwdInput) pwdInput.focus();
            return;
          }
          const remSec = Math.ceil(remainingMs / 1000);
          if (errMsg) {
            errMsg.textContent = "Terlalu banyak percobaan gagal. Coba lagi dalam " + formatRemainingSeconds(remSec) + ".";
            errMsg.style.display = "block";
          }
        };

        updateTimerUI();
        if (!lockCountdownTimer) {
          lockCountdownTimer = setInterval(updateTimerUI, 1000);
        }
        return true;
      }

      return false;
    }

    function recordFailedPasswordAttempt() {
      const state = readLockState();
      state.failCount += 1;

      if (state.failCount >= MAX_PWD_ATTEMPTS) {
        state.lockLevel += 1;
        const lockoutMs = BASE_LOCKOUT_SECONDS * 1000 * Math.pow(2, state.lockLevel - 1);
        state.lockUntil = Date.now() + lockoutMs;
        state.failCount = 0;
        writeLockState(state);
        syncGateLockState();
        return;
      }

      writeLockState(state);
      const remainingTries = MAX_PWD_ATTEMPTS - state.failCount;
      const errMsg = document.getElementById("gateErrorMsg");
      if (errMsg) {
        errMsg.textContent = "Password tidak valid. Sisa percobaan: " + remainingTries + " kali.";
        errMsg.style.display = "block";
      }
    }

    function base64ToBytes(b64) {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }

    function utf8ToBytes(str) {
      if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(str);
      const utf8 = unescape(encodeURIComponent(str));
      const out = new Uint8Array(utf8.length);
      for (let i = 0; i < utf8.length; i++) out[i] = utf8.charCodeAt(i);
      return out;
    }

    function bytesToUtf8(bytes) {
      if (typeof TextDecoder !== "undefined") return new TextDecoder("utf-8").decode(bytes);
      let bin = "";
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return decodeURIComponent(escape(bin));
    }

    function constantTimeEqual(a, b) {
      if (!a || !b || a.length !== b.length) return false;
      let diff = 0;
      for (let i = 0; i < a.length; i++) diff |= (a[i] ^ b[i]);
      return diff === 0;
    }

    const SHA256_K = new Uint32Array([
      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
    ]);

    function sha256Fallback(msg) {
      const len = msg.length;
      const bitLen = len * 8;
      const padLen = (((len + 8) >> 6) + 1) * 64;
      const buf = new Uint8Array(padLen);
      buf.set(msg);
      buf[len] = 0x80;
      const view = new DataView(buf.buffer);
      view.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
      view.setUint32(padLen - 4, bitLen >>> 0, false);

      let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
      let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
      const w = new Uint32Array(64);

      for (let off = 0; off < padLen; off += 64) {
        for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
        for (let i = 16; i < 64; i++) {
          const s0 = ((w[i-15] >>> 7) | (w[i-15] << 25)) ^ ((w[i-15] >>> 18) | (w[i-15] << 14)) ^ (w[i-15] >>> 3);
          const s1 = ((w[i-2] >>> 17) | (w[i-2] << 15)) ^ ((w[i-2] >>> 19) | (w[i-2] << 13)) ^ (w[i-2] >>> 10);
          w[i] = (w[i-16] + s0 + w[i-7] + s1) >>> 0;
        }
        let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
        for (let i = 0; i < 64; i++) {
          const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
          const ch = (e & f) ^ (~e & g);
          const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
          const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
          const maj = (a & b) ^ (a & c) ^ (b & c);
          const temp2 = (S0 + maj) >>> 0;
          h = g; g = f; f = e; e = (d + temp1) >>> 0;
          d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
        }
        h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
        h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
      }
      const out = new Uint8Array(32);
      const ov = new DataView(out.buffer);
      ov.setUint32(0, h0, false); ov.setUint32(4, h1, false); ov.setUint32(8, h2, false); ov.setUint32(12, h3, false);
      ov.setUint32(16, h4, false); ov.setUint32(20, h5, false); ov.setUint32(24, h6, false); ov.setUint32(28, h7, false);
      return out;
    }

    function hmacSha256Fallback(key, msg) {
      let k = key.length > 64 ? sha256Fallback(key) : key;
      const kPad = new Uint8Array(64);
      kPad.set(k);
      const inner = new Uint8Array(64 + msg.length);
      const outer = new Uint8Array(64 + 32);
      for (let i = 0; i < 64; i++) {
        inner[i] = kPad[i] ^ 0x36;
        outer[i] = kPad[i] ^ 0x5c;
      }
      inner.set(msg, 64);
      outer.set(sha256Fallback(inner), 64);
      return sha256Fallback(outer);
    }

    function pbkdf2Sha256Fallback(passBytes, saltBytes, iterations, dkLen) {
      const blocks = Math.ceil(dkLen / 32);
      const out = new Uint8Array(blocks * 32);
      const saltIdx = new Uint8Array(saltBytes.length + 4);
      saltIdx.set(saltBytes);
      for (let i = 1; i <= blocks; i++) {
        saltIdx[saltBytes.length]     = (i >>> 24) & 0xff;
        saltIdx[saltBytes.length + 1] = (i >>> 16) & 0xff;
        saltIdx[saltBytes.length + 2] = (i >>> 8) & 0xff;
        saltIdx[saltBytes.length + 3] = i & 0xff;
        let u = hmacSha256Fallback(passBytes, saltIdx);
        const t = new Uint8Array(u);
        for (let j = 2; j <= iterations; j++) {
          u = hmacSha256Fallback(passBytes, u);
          for (let k = 0; k < 32; k++) t[k] ^= u[k];
        }
        out.set(t, (i - 1) * 32);
      }
      return out.subarray(0, dkLen);
    }

    const AES_SBOX = new Uint8Array(256), AES_INV_SBOX = new Uint8Array(256);
    (function initAesTables() {
      const p = new Uint8Array(256), q = new Uint8Array(256);
      let x = 1;
      for (let i = 0; i < 256; i++) {
        p[i] = x; q[x] = i;
        x = (x << 1) ^ (x & 0x80 ? 0x11b : 0);
      }
      AES_SBOX[0] = 0x63; AES_INV_SBOX[0x63] = 0;
      for (let i = 1; i < 256; i++) {
        let s = p[255 - q[i]];
        s = s ^ ((s << 1) | (s >>> 7)) ^ ((s << 2) | (s >>> 6)) ^ ((s << 3) | (s >>> 5)) ^ ((s << 4) | (s >>> 4)) ^ 0x63;
        s &= 0xff;
        AES_SBOX[i] = s;
        AES_INV_SBOX[s] = i;
      }
    })();

    function gmul(a, b) {
      let res = 0;
      for (let i = 0; i < 8; i++) {
        if (b & 1) res ^= a;
        const hi = a & 0x80;
        a = (a << 1) & 0xff;
        if (hi) a ^= 0x1b;
        b >>>= 1;
      }
      return res;
    }

    function aes256ExpandKey(key) {
      const RCON = [0x00, 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40];
      const w = new Uint32Array(60);
      for (let i = 0; i < 8; i++) {
        w[i] = ((key[4*i] << 24) | (key[4*i+1] << 16) | (key[4*i+2] << 8) | key[4*i+3]) >>> 0;
      }
      const subWord = (word) => (
        (AES_SBOX[(word >>> 24) & 0xff] << 24) |
        (AES_SBOX[(word >>> 16) & 0xff] << 16) |
        (AES_SBOX[(word >>> 8) & 0xff] << 8) |
        AES_SBOX[word & 0xff]
      ) >>> 0;
      for (let i = 8; i < 60; i++) {
        let temp = w[i - 1];
        if (i % 8 === 0) {
          temp = (((temp << 8) | (temp >>> 24)) >>> 0);
          temp = (subWord(temp) ^ (RCON[i / 8] << 24)) >>> 0;
        } else if (i % 8 === 4) {
          temp = subWord(temp);
        }
        w[i] = (w[i - 8] ^ temp) >>> 0;
      }
      return w;
    }

    function aes256DecryptBlock(block, w, out, outOff) {
      const s = new Uint8Array(block);
      const addRoundKey = (round) => {
        for (let c = 0; c < 4; c++) {
          const k = w[round * 4 + c];
          s[c*4]   ^= (k >>> 24) & 0xff;
          s[c*4+1] ^= (k >>> 16) & 0xff;
          s[c*4+2] ^= (k >>> 8) & 0xff;
          s[c*4+3] ^= k & 0xff;
        }
      };
      addRoundKey(14);
      for (let round = 13; round >= 0; round--) {
        let t = s[13]; s[13] = s[9]; s[9] = s[5]; s[5] = s[1]; s[1] = t;
        t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
        t = s[3]; s[3] = s[7]; s[7] = s[11]; s[11] = s[15]; s[15] = t;
        for (let i = 0; i < 16; i++) s[i] = AES_INV_SBOX[s[i]];
        addRoundKey(round);
        if (round > 0) {
          for (let c = 0; c < 4; c++) {
            const i = c * 4;
            const s0 = s[i], s1 = s[i+1], s2 = s[i+2], s3 = s[i+3];
            s[i]   = gmul(s0,0x0e) ^ gmul(s1,0x0b) ^ gmul(s2,0x0d) ^ gmul(s3,0x09);
            s[i+1] = gmul(s0,0x09) ^ gmul(s1,0x0e) ^ gmul(s2,0x0b) ^ gmul(s3,0x0d);
            s[i+2] = gmul(s0,0x0d) ^ gmul(s1,0x09) ^ gmul(s2,0x0e) ^ gmul(s3,0x0b);
            s[i+3] = gmul(s0,0x0b) ^ gmul(s1,0x0d) ^ gmul(s2,0x09) ^ gmul(s3,0x0e);
          }
        }
      }
      out.set(s, outOff);
    }

    function aes256CbcDecryptFallback(encKey, iv, cipherBytes) {
      if (cipherBytes.length === 0 || cipherBytes.length % 16 !== 0) {
        throw new Error("INVALID_CIPHERTEXT");
      }
      const w = aes256ExpandKey(encKey);
      const out = new Uint8Array(cipherBytes.length);
      let prev = iv;
      for (let off = 0; off < cipherBytes.length; off += 16) {
        const block = cipherBytes.subarray(off, off + 16);
        aes256DecryptBlock(block, w, out, off);
        for (let j = 0; j < 16; j++) out[off + j] ^= prev[j];
        prev = block;
      }
      const pad = out[out.length - 1];
      if (pad < 1 || pad > 16) throw new Error("INVALID_PADDING");
      for (let i = out.length - pad; i < out.length; i++) {
        if (out[i] !== pad) throw new Error("INVALID_PADDING");
      }
      return out.subarray(0, out.length - pad);
    }

    async function decryptPortfolioVault(password, vault) {
      const saltBytes = base64ToBytes(vault.salt);
      const ivBytes   = base64ToBytes(vault.iv);
      const macBytes  = base64ToBytes(vault.mac);
      const ctBytes   = base64ToBytes(vault.ct);
      const passBytes = utf8ToBytes(password);

      const macInput = new Uint8Array(saltBytes.length + ivBytes.length + ctBytes.length);
      macInput.set(saltBytes, 0);
      macInput.set(ivBytes, saltBytes.length);
      macInput.set(ctBytes, saltBytes.length + ivBytes.length);

      let plainBytes;
      const hasSubtle = (typeof window !== "undefined" && window.crypto && window.crypto.subtle);

      if (hasSubtle) {
        const baseKey = await window.crypto.subtle.importKey(
          "raw", passBytes, "PBKDF2", false, ["deriveBits"]
        );
        const derivedBits = await window.crypto.subtle.deriveBits(
          { name: "PBKDF2", salt: saltBytes, iterations: vault.iter, hash: "SHA-256" },
          baseKey,
          512
        );
        const derivedArr = new Uint8Array(derivedBits);
        const encKeyBytes = derivedArr.subarray(0, 32);
        const macKeyBytes = derivedArr.subarray(32, 64);

        const hmacKey = await window.crypto.subtle.importKey(
          "raw", macKeyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]
        );
        const isValidMac = await window.crypto.subtle.verify("HMAC", hmacKey, macBytes, macInput);
        if (!isValidMac) throw new Error("AUTH_FAILED");

        const aesKey = await window.crypto.subtle.importKey(
          "raw", encKeyBytes, { name: "AES-CBC" }, false, ["decrypt"]
        );
        const plainBuf = await window.crypto.subtle.decrypt(
          { name: "AES-CBC", iv: ivBytes }, aesKey, ctBytes
        );
        plainBytes = new Uint8Array(plainBuf);
      } else {
        const derivedArr = pbkdf2Sha256Fallback(passBytes, saltBytes, vault.iter, 64);
        const encKeyBytes = derivedArr.subarray(0, 32);
        const macKeyBytes = derivedArr.subarray(32, 64);

        const computedMac = hmacSha256Fallback(macKeyBytes, macInput);
        if (!constantTimeEqual(computedMac, macBytes)) throw new Error("AUTH_FAILED");

        plainBytes = aes256CbcDecryptFallback(encKeyBytes, ivBytes, ctBytes);
      }

      return JSON.parse(bytesToUtf8(plainBytes));
    }

    let humanMoveCount = 0;
    let lastMoveTime = 0;

    document.addEventListener('pointermove', function(e) {
      if (e.isTrusted) {
        humanMoveCount++;
        lastMoveTime = Date.now();
      }
    }, { passive: true });

    function isHumanInteraction(e) {
      // Event hasil ketikan/sentuhan asli dari pengguna dianggap manusia.
      // Sebelumnya butuh pointermove (mouse); di HP/keyboard tidak pernah terpenuhi,
      // sehingga Enter dan tombol diabaikan tanpa pesan apa pun.
      if (e && e.isTrusted === false) return false;
      return true;
    }

    const MAX_ACTIONS_WINDOW = 6;
    const ACTION_WINDOW_MS = 1500;
    let onSecNoticeClose = null;

    function showSecurityNotice(title, message, callback) {
      const titleEl = document.getElementById("secNoticeTitle");
      const msgEl = document.getElementById("secNoticeMsg");
      const overlay = document.getElementById("secNoticeOverlay");

      if (titleEl) titleEl.textContent = title;
      if (msgEl) msgEl.textContent = message;
      onSecNoticeClose = callback || null;

      if (overlay) overlay.style.display = "flex";
    }

    function closeSecurityNotice() {
      const overlay = document.getElementById("secNoticeOverlay");
      if (overlay) overlay.style.display = "none";
      if (typeof onSecNoticeClose === "function") {
        const cb = onSecNoticeClose;
        onSecNoticeClose = null;
        cb();
      }
    }

    function checkRateLimit() {
      if (sessionStorage.getItem("sys_lockout") === "true") {
        showSecurityNotice(
          "Akses Dibatasi",
          "Sesi Anda teruji melakukan interaksi berulang secara tidak wajar. Pembatasan akses berlaku untuk sesi ini."
        );
        return false;
      }

      let history = [];
      try {
        history = JSON.parse(sessionStorage.getItem("act_timestamps") || "[]");
      } catch(e) { history = []; }

      const now = Date.now();
      history = history.filter(ts => now - ts < ACTION_WINDOW_MS);
      history.push(now);
      sessionStorage.setItem("act_timestamps", JSON.stringify(history));

      if (history.length > MAX_ACTIONS_WINDOW) {
        sessionStorage.setItem("sys_lockout", "true");
        showSecurityNotice(
          "Sesi Terkunci Otomatis",
          "Terlalu banyak permintaan diterima dalam rentang waktu singkat. Sesi akan dimuat ulang untuk menjaga stabilitas.",
          () => {
            window.location.reload();
          }
        );
        return false;
      }
      return true;
    }

    function initDomMutationNoise() {
      setInterval(() => {
        let trap = document.getElementById("sysBotNoiseTrap");
        if (!trap) {
          trap = document.createElement("div");
          trap.id = "sysBotNoiseTrap";
          trap.style.cssText = "position:absolute; width:1px; height:1px; overflow:hidden; opacity:0; pointer-events:none;";
          trap.setAttribute("aria-hidden", "true");
          document.body.appendChild(trap);
        }
        const randHash = Math.random().toString(36).substring(2, 10);
        trap.innerHTML = `<span data-node="${randHash}">Honeypot-Token-${randHash}</span>`;
      }, 3500);
    }

    function getObfText(key) {
      return (_obfDict && _obfDict[key]) ? _decode(_obfDict[key]) : "";
    }

    function hydrateObfuscatedTexts() {
      if (!_obfDict) return;
      document.querySelectorAll('[data-obf]').forEach(el => {
        const key = el.getAttribute('data-obf');
        const text = getObfText(key);
        if (text) el.innerHTML = text;
      });

      document.querySelectorAll('[data-obf-href]').forEach(el => {
        const key = el.getAttribute('data-obf-href');
        const url = getObfText(key);
        if (url) el.href = url;
      });
    }

    function assembleFullName() {
      if (!_obfDict) return;
      hydrateObfuscatedTexts();

      const fullName = getObfText('fu_nm');
      const firstName = getObfText('fs_nm');
      const role = getObfText('re_te');
      const phone = getObfText('ph_nu');
      const mail = getObfText('el_ar');
      const linkedin = getObfText('lk_m');
      const drive = getObfText('de_m');
      const ghUser = getObfText('gh_user');
      const ghUrl = getObfText('gh_url');
      const ghSite = getObfText('gh_site');

      const hero = document.getElementById("heroNameTitle");
      if (hero) hero.textContent = fullName;

      const cvName = document.getElementById("cvCandidateName");
      if (cvName) cvName.textContent = fullName.toUpperCase();

      const navBrand = document.getElementById("navBrandName");
      if (navBrand) navBrand.textContent = firstName;

      const cvRole = document.getElementById("cvCandidateRole");
      if (cvRole) cvRole.innerHTML = role;

      const phoneEl = document.getElementById("contactPhone");
      if (phoneEl) {
        phoneEl.textContent = phone;
        phoneEl.href = "https://wa.me/62" + phone.replace(/\D/g, "").replace(/^0/, "");
      }

      const mailEl = document.getElementById("contactMail");
      if (mailEl) {
        mailEl.textContent = mail;
        mailEl.href = "mailto:" + mail;
      }

      const lkEl = document.getElementById("contactLinkedin");
      if (lkEl) lkEl.href = linkedin;

      const driveEl = document.getElementById("contactDrive");
      if (driveEl) driveEl.href = drive;

      const qrLink = document.getElementById("cvQrLink");
      if (qrLink) qrLink.href = drive;

      const ghUrlEl = document.getElementById("contactGithubUrl");
      if (ghUrlEl) {
        ghUrlEl.href = ghUrl;
        ghUrlEl.textContent = "github.com/" + ghUser;
      }

      const ghSiteEl = document.getElementById("contactGithubPage");
      if (ghSiteEl) {
        ghSiteEl.href = ghSite;
        ghSiteEl.textContent = ghUser + ".github.io";
      }

      const footerBrand = document.getElementById("footerBrand");
      if (footerBrand) {
        footerBrand.textContent = ghUser + " \u2022 Portfolio";
      }
    }

    function syncHeroVisuals() {
      const src = document.getElementById("cvRoot");
      const vis = document.getElementById("heroVisuals");
      const links = document.getElementById("heroLinks");
      if (!src || !vis || !links) return;
      const hv = src.querySelector(".header-visuals");
      const cm = src.querySelector(".contact-matrix");
      vis.innerHTML = hv ? hv.outerHTML : "";
      links.innerHTML = cm ? cm.outerHTML : "";
      links.querySelectorAll('[id="contactGithubPassItem"]').forEach(e => e.remove());
      vis.querySelectorAll(".qr-tooltip").forEach(e => e.remove());
    }
    window.syncHeroVisuals = syncHeroVisuals;

    function getSecureAssetUrls(key) {
      if (!_secureAssetsMap) return null;
      const item = _secureAssetsMap[key];
      if (!item) return null;
      const fileId = _decode(item.id);
      const dHost = getObfText('gd_host');
      const docHost = getObfText('doc_host');

      if (item.driveType === "doc") {
        return {
          viewUrl: "https://" + docHost + "/document/d/" + fileId + "/edit?usp=sharing",
          embedUrl: "https://" + docHost + "/document/d/" + fileId + "/preview",
          directUrl: "https://" + docHost + "/document/d/" + fileId + "/preview",
          type: item.type,
          driveType: item.driveType
        };
      }
      if (item.driveType === "folder") {
        return {
          viewUrl: "https://" + dHost + "/drive/folders/" + fileId + "?usp=sharing",
          embedUrl: "https://" + dHost + "/embeddedfolderview?id=" + fileId + "#grid",
          directUrl: "https://" + dHost + "/drive/folders/" + fileId + "?usp=sharing",
          type: item.type,
          driveType: item.driveType
        };
      }
      return {
        viewUrl: "https://" + dHost + "/file/d/" + fileId + "/view?usp=sharing",
        embedUrl: "https://" + dHost + "/file/d/" + fileId + "/preview",
        directUrl: item.type === "image" ? ("https://" + getObfText('gh_host') + "/d/" + fileId) : ("https://" + dHost + "/file/d/" + fileId + "/preview"),
        type: item.type,
        driveType: item.driveType
      };
    }

    function getSecurePhotoUrl() {
      const res = getSecureAssetUrls("pato");
      return res ? res.directUrl : "";
    }

    function getSecurePhotoDriveUrl() {
      const res = getSecureAssetUrls("pato");
      return res ? res.viewUrl : "";
    }

    function getSecureKind(secItem, ext, secKey) {
      if (!secItem || secItem.type === 'image') return null;
      const e = (ext || '').toLowerCase();
      const k = secKey || '';
      if (secItem.driveType === 'doc' || secItem.type === 'document' || e === 'doc' || e === 'docx' || k.endsWith('-doc')) return 'doc';
      if (e === 'pdf' || k.endsWith('-pdf')) return 'pdf';
      return 'drive';
    }

    function getFileThumbnail(title, ext, secKey) {
      let color = "#0284c7";
      let label = (ext || "").toUpperCase();

      const secItem = (secKey && _secureAssetsMap && _secureAssetsMap[secKey]) ? _secureAssetsMap[secKey] : null;
      const secKind = getSecureKind(secItem, ext, secKey);
      if (secKind === "doc") {
        color = "#2563eb";
        label = "GOOGLE DOCS";
      } else if (secKind === "pdf") {
        color = "#dc2626";
        label = "GOOGLE PDF";
      } else if (secKind === "drive") {
        color = "#0284c7";
        label = "GOOGLE DRIVE";
      } else {
        if (ext === 'zip') { color = "#d97706"; label = "ZIP"; }
        else if (ext === 'xlsx') { color = "#16a34a"; label = "EXCEL"; }
        else if (ext === 'docx') { color = "#2563eb"; label = "WORD"; }
        else if (ext === 'pdf') { color = "#dc2626"; label = "PDF"; }
      }

      const isLong = label.length > 6;
      const rectWidth = isLong ? 140 : 100;
      const rectX = Math.round((480 - rectWidth) / 2);
      const fontSize = isLong ? 12 : 16;
      const safeTitle = (title || "").substring(0, 36).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

      return `data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='480' height='270' viewBox='0 0 480 270'%3E%3Crect fill='%23f1f5f9' width='480' height='270'/%3E%3Crect x='${rectX}' y='55' width='${rectWidth}' height='120' rx='8' fill='${encodeURIComponent(color)}' fill-opacity='0.15' stroke='${encodeURIComponent(color)}' stroke-width='2'/%3E%3Ctext fill='${encodeURIComponent(color)}' font-family='monospace' font-size='${fontSize}' font-weight='bold' x='50%25' y='125' text-anchor='middle'%3E${label}%3C/text%3E%3Ctext fill='%23475569' font-family='sans-serif' font-size='11' font-weight='600' x='50%25' y='210' text-anchor='middle'%3E${encodeURIComponent(safeTitle)}%3C/text%3E%3C/svg%3E`;
    }

    const loadedImagesCache = new Set();
    let isGateDismissed = false;
    let currentCategory = "all";
    let currentFunction = "all";
    let selectedCompanies = new Set();
    let selectedFunctions = new Set();
    let MS_DEFS = [];
    let currentSearchKeyword = "";
    let currentPage = 1;
    const itemsPerPage = 12;

    let allCardNodes = [];
    let filteredCardNodes = [];
    let currentModalIndex = -1;

    const ICON_EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
    const ICON_DL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0-5-5m5 5 5-5M4 21h16"/></svg>';
    const ICON_LINK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>';
    const ICON_FILE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/></svg>';
    function typeKeyOf(ext, up) {
      const s = ((ext || '') + ' ' + (up || '')).toLowerCase();
      if (/pdf/.test(s)) return 'pdf';
      if (/png|jpe?g|webp|gif|svg/.test(s)) return 'img';
      if (/docx?|docs/.test(s)) return 'doc';
      if (/xlsx?|csv|sheet/.test(s)) return 'xls';
      if (/pptx?|slide/.test(s)) return 'ppt';
      if (/zip|rar|7z/.test(s)) return 'zip';
      return 'other';
    }

    function renderDynamicCards() {
      if (!_cardData || !_obfDict) return;
      const grid = document.getElementById("projectGrid");
      if (!grid) return;
      grid.innerHTML = "";

      const fullNameMerged = getObfText('fs_nm') + getObfText('fu_nm');

      _cardData.forEach(item => {
        let companyKey = _decode(item.ck);
        let fnType = _decode(item.fn);
        let searchText = _decode(item.st);
        let ext = _decode(item.ex);
        let cleanTitle = _decode(item.tt);
        let descText = _decode(item.dc);
        let domain = _decode(item.dm);
        let companyName = _decode(item.cn);
        let slugPath = _decode(item.sr);
        let secureKey = _decode(item.sk);
        let isPasFoto = item.pf;
        let isObfuscatedName = item.ob;

        if (isObfuscatedName) {
          cleanTitle = fullNameMerged + "_08_X-RPL";
          searchText = (cleanTitle + " " + domain + " " + companyName + " " + slugPath).toLowerCase();
          descText = "Berkas arsip: " + cleanTitle + " &bull; " + companyName;
        }

        const isImage = ['png', 'jpg', 'jpeg', 'webp'].includes(ext);
        const icon = isImage ? '&#128444;&#65039;' : ((ext === 'pdf' || ext === 'docx') ? ICON_FILE : (secureKey !== '' ? '&#9729;&#65039;' : '&#128193;'));
        const badgeDomain = (domain.split('/'))[0];
        const btnLoad = isImage ? "<button type='button' class='btn-load-single'>Muat Gambar</button>" : "";
        const secItem = (secureKey && _secureAssetsMap && _secureAssetsMap[secureKey]) ? _secureAssetsMap[secureKey] : null;
        const cleanExt = (ext && ext.toLowerCase() !== 'null') ? ext.toLowerCase() : '';
        let extUpper = cleanExt.toUpperCase();

        const secKind = getSecureKind(secItem, cleanExt, secureKey);
        if (secKind === 'doc') {
          extUpper = 'GOOGLE DOCS';
        } else if (secKind === 'pdf') {
          extUpper = 'GOOGLE PDF';
        } else if (secKind === 'drive') {
          extUpper = 'GOOGLE DRIVE';
        } else if (!extUpper) {
          extUpper = 'FILE';
        }
        const badgeType = secKind ? ({ pdf: 'pdf', doc: 'doc', drive: 'other' })[secKind] : typeKeyOf(ext, extUpper);

        const article = document.createElement("article");
        article.className = "card-item";
        article.dataset.company = companyKey;
        article.dataset.function = fnType;
        article.dataset.search = searchText;
        article.dataset.ext = ext;
        article.dataset.title = cleanTitle;
        article.dataset.desc = descText;
        article.dataset.domain = domain;
        article.dataset.src = slugPath;
        if (isPasFoto) article.dataset.isPhoto = "true";
        if (secureKey) article.dataset.secureKey = secureKey;

        article.innerHTML = `
          <div class="card-thumb">
            <span class="domain-badge-float">&#127760; ${domain}</span>
            <div class="card-thumb-placeholder">
              <span class="ph-icon">${icon}</span>
              <span class="ph-text">${domain}</span>
              ${btnLoad}
            </div>
            <img class="card-thumb-image" data-src="${slugPath}" alt="${cleanTitle}">
          </div>
          <div class="card-body">
            <span class="company-tag-badge">${companyName}</span>
            <h3 class="card-title">${cleanTitle}</h3>
            <p class="card-desc">${descText}</p>
            <div class="card-meta">
              <span class="type-badge type-${badgeType}">${ICON_FILE}<span>${extUpper || "FILE"}</span></span>
              <span class="domain-chip" title="${badgeDomain}">${badgeDomain}</span>
            </div>
            <div class="card-actions">
              <button type="button" class="btn-preview">${ICON_EYE}<span>Pratinjau</span></button>
              <a href="${slugPath}" download class="btn-download" title="Unduh berkas">${ICON_DL}<span>Unduh</span></a>
            </div>
          </div>
        `;

        grid.appendChild(article);
      });

      allCardNodes = Array.from(document.querySelectorAll('.card-item'));
      filteredCardNodes = [...allCardNodes];

      document.querySelectorAll('.card-item[data-secure-key]').forEach(card => {
        const secKey = card.dataset.secureKey;
        if (secKey && secKey !== 'pato' && secKey !== 'smk-gt-ik-png') {
          const secUrls = getSecureAssetUrls(secKey);
          if (secUrls && secUrls.viewUrl) {
            const dl = card.querySelector('.btn-download');
            if (dl) {
              dl.href = secUrls.viewUrl;
              dl.target = "_blank";
              dl.removeAttribute("download");
              const isDoc = secUrls.driveType === 'doc' || secUrls.type === 'document';
              dl.title = isDoc ? "Buka di Google Docs" : "Buka di Google Drive";
              dl.innerHTML = isDoc ? ICON_FILE + "<span>Docs</span>" : ICON_LINK + "<span>Drive</span>";
            }
          }
        }
      });
    }

    async function dismissWelcomeGate(e) {
      if (!isHumanInteraction(e)) return;
      if (syncGateLockState()) return;

      const pwdInput = document.getElementById("gatePasswordInput");
      const errMsg = document.getElementById("gateErrorMsg");
      const btnEnter = document.getElementById("btnEnterGate");
      const password = pwdInput ? pwdInput.value : "";

      if (!password) {
        if (errMsg) {
          errMsg.textContent = "Harap masukkan password terlebih dahulu.";
          errMsg.style.display = "block";
        }
        if (pwdInput) pwdInput.focus();
        return;
      }

      if (errMsg) errMsg.style.display = "none";
      if (btnEnter) {
        btnEnter.disabled = true;
        btnEnter.innerHTML = "&#9203; Memverifikasi...";
      }

      await new Promise(r => setTimeout(r, 30));

      let isUnlocked = false;
      try {
        let unlocked = null;
        for (const v of _encryptedVaults) {
          try { unlocked = await decryptPortfolioVault(password, v); } catch (e) { unlocked = null; }
          if (unlocked) break;
        }
        if (!unlocked || !unlocked.obfDict || !unlocked.cardData) {
          throw new Error("INVALID_VAULT");
        }

        clearLockState();
        _obfDict = unlocked.obfDict;
        _secureAssetsMap = unlocked.secureAssetsMap;
        _cardData = unlocked.cardData;
        document.getElementById('heroDescText').innerHTML = unlocked.hero || '';
        document.getElementById('filterCompanySelect').innerHTML = unlocked.options.perusahaan;
        document.getElementById('filterFunctionSelect').innerHTML = unlocked.options.fungsi;
        const picker = document.getElementById('cvPicker');
        const showCv = i => {
          const c = unlocked.cvs[i];
          _obfDict = c.dict;
          document.getElementById('cvRoot').innerHTML = c.html;
          assembleFullName();
        };
        picker.innerHTML = '';
        unlocked.cvs.forEach((c, i) => picker.add(new Option(c.name, i)));
        picker.style.display = unlocked.cvs.length > 1 ? 'block' : 'none';
        picker.onchange = () => { showCv(+picker.value); loadCvAssets(); };
        showCv(0);

        if (pwdInput) pwdInput.value = "";
        assembleFullName();
        renderDynamicCards();
        renderFilterChips();

        const gate = document.getElementById('welcomeGateOverlay');
        if (gate) gate.remove();
        isGateDismissed = true;
        isUnlocked = true;
        executeFilter();
        loadCvAssets();
        syncHeroVisuals();
      } catch (err) {
        if (pwdInput) pwdInput.value = "";
        recordFailedPasswordAttempt();
      } finally {
        if (!isUnlocked && btnEnter) {
          btnEnter.innerHTML = "&#128274; Buka &amp; Eksplorasi Portofolio";
          if (!syncGateLockState()) {
            btnEnter.disabled = false;
            if (pwdInput) pwdInput.focus();
          }
        }
      }
    }

    function loadCvAssets() {
      if (!isGateDismissed || !_obfDict) return;
      assembleFullName();
      const photo = document.getElementById('cvPhotoImg');
      if (photo && !photo.src) {
        photo.onerror = () => safeImageError(photo, 'FOTO');
        photo.src = getSecurePhotoUrl();
      }
      const qr = document.getElementById('cvQrImg');
      if (qr && !qr.src) {
        const driveInfo = getSecureAssetUrls("drive-portfolio-folder");
        if (driveInfo && driveInfo.viewUrl) {
          qr.onerror = () => safeImageError(qr, 'QR DRIVE');
          qr.src = "https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=" + encodeURIComponent(driveInfo.viewUrl);
        }
      }
    }

    function loadSingleThumb(cardElem) {
      if (!isGateDismissed) return;
      const cardThumb = cardElem.querySelector('.card-thumb');
      const img = cardThumb.querySelector('.card-thumb-image');
      const secKey = cardElem.dataset.secureKey;
      const secUrls = secKey ? getSecureAssetUrls(secKey) : null;
      const isPhoto = cardElem.dataset.isPhoto === 'true' || secKey === 'pato';

      let src = "";
      if (secUrls && secUrls.type === 'image') {
        src = secUrls.directUrl;
      } else if (isPhoto) {
        src = getSecurePhotoUrl();
      } else {
        src = img.dataset.src;
      }
      if (!src) return;

      if (loadedImagesCache.has(src)) {
        img.src = src;
        cardThumb.classList.add('is-loaded');
        return;
      }

      img.onload = () => {
        loadedImagesCache.add(src);
        cardThumb.classList.add('is-loaded');
      };
      img.onerror = () => {
        safeImageError(img, img.alt);
        cardThumb.classList.add('is-loaded');
      };
      img.src = src;
    }

    function executeFilter() {
      if (!isGateDismissed) return;

      filteredCardNodes = allCardNodes.filter(card => {
        const matchCompany = selectedCompanies.size === 0 || selectedCompanies.has(card.dataset.company);
        const matchFn = selectedFunctions.size === 0 || selectedFunctions.has(card.dataset.function);
        const matchSearch = (currentSearchKeyword === "" || card.dataset.search.includes(currentSearchKeyword));
        return matchCompany && matchFn && matchSearch;
      });

      currentPage = 1;
      updateActiveFilterStatus();
      renderPaginationControls();
    }

    let searchTimer = null;
    function handleSearchInput(val) {
      currentSearchKeyword = (val || "").toLowerCase().trim();
      const clearBtn = document.getElementById("searchClearBtn");
      if (clearBtn) clearBtn.style.display = currentSearchKeyword.length > 0 ? "block" : "none";

      clearTimeout(searchTimer);
      searchTimer = setTimeout(executeFilter, 150);
    }

    function clearSearchInput() {
      const input = document.getElementById("projectSearchInput");
      if (input) input.value = "";
      const clearBtn = document.getElementById("searchClearBtn");
      if (clearBtn) clearBtn.style.display = "none";
      currentSearchKeyword = "";
      executeFilter();
    }

    function resetAllFilters() {
      selectedCompanies.clear();
      selectedFunctions.clear();
      currentSearchKeyword = "";
      const input = document.getElementById("projectSearchInput");
      if (input) input.value = "";
      const clearBtn = document.getElementById("searchClearBtn");
      if (clearBtn) clearBtn.style.display = "none";
      MS_DEFS.forEach(d => {
        const s = d.box.querySelector('.ms-search');
        if (s) { s.value = ""; s.dispatchEvent(new Event("input")); }
      });
      syncFilterChips();
      executeFilter();
    }

    function updateActiveFilterStatus() {
      const statusTag = document.getElementById("statusCountTag");
      const parts = [];
      MS_DEFS.forEach(d => {
        if (!d.set.size) return;
        if (d.set.size === 1) {
          const only = d.opts.find(o => d.set.has(o.value));
          parts.push(only ? only.textContent.trim() : "1 pilihan");
        } else {
          parts.push(d.set.size + " " + d.label.toLowerCase());
        }
      });
      if (currentSearchKeyword !== "") parts.push('"' + currentSearchKeyword + '"');
      if (statusTag) {
        statusTag.textContent = parts.length
          ? parts.join(" + ") + " (" + filteredCardNodes.length + " berkas)"
          : "Semua Berkas (" + filteredCardNodes.length + " modul)";
      }
    }

    function renderPaginationControls() {
      allCardNodes.forEach(c => c.style.display = 'none');

      const totalItems = filteredCardNodes.length;
      const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
      if (currentPage > totalPages) currentPage = totalPages;

      const startIndex = (currentPage - 1) * itemsPerPage;
      const paginatedItems = filteredCardNodes.slice(startIndex, startIndex + itemsPerPage);

      paginatedItems.forEach(card => {
        card.style.display = '';
        const ext = card.dataset.ext;
        if (!['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
          const cardThumb = card.querySelector('.card-thumb');
          const img = cardThumb.querySelector('.card-thumb-image');
          if (!img.src) {
            img.src = getFileThumbnail(card.dataset.title, ext, card.dataset.secureKey);
            cardThumb.classList.add('is-loaded');
          }
        }
      });

      const bar = document.getElementById("paginationBar");
      if (!bar) return;
      bar.innerHTML = "";
      if (totalPages <= 1) return;

      const prevBtn = document.createElement("button");
      prevBtn.className = "page-btn";
      prevBtn.innerHTML = "&larr; Sebelumnya";
      prevBtn.disabled = currentPage === 1;
      prevBtn.onclick = () => { currentPage--; renderPaginationControls(); window.scrollTo({ top: 380, behavior: "smooth" }); };
      bar.appendChild(prevBtn);

      for (let i = 1; i <= totalPages; i++) {
        if (i === 1 || i === totalPages || (i >= currentPage - 2 && i <= currentPage + 2)) {
          const numBtn = document.createElement("button");
          numBtn.className = `page-btn ${i === currentPage ? 'active' : ''}`;
          numBtn.textContent = i;
          numBtn.onclick = () => { currentPage = i; renderPaginationControls(); window.scrollTo({ top: 380, behavior: "smooth" }); };
          bar.appendChild(numBtn);
        } else if (i === currentPage - 3 || i === currentPage + 3) {
          const dots = document.createElement("span");
          dots.style.padding = "0 4px";
          dots.style.color = "var(--text-muted)";
          dots.textContent = "...";
          bar.appendChild(dots);
        }
      }

      const nextBtn = document.createElement("button");
      nextBtn.className = "page-btn";
      nextBtn.innerHTML = "Berikutnya &rarr;";
      nextBtn.disabled = currentPage === totalPages;
      nextBtn.onclick = () => { currentPage++; renderPaginationControls(); window.scrollTo({ top: 380, behavior: "smooth" }); };
      bar.appendChild(nextBtn);
    }

    let currentZoom = 1.0;
    const minZoom = 0.2;
    const maxZoom = 4.0;

    function updateZoomDisplay() {
      const img = document.getElementById("modalImg");
      const wrapper = document.getElementById("modalImgWrapper");
      wrapper.style.width = "auto";
      img.style.width = `${Math.round(currentZoom * 100)}%`;
      document.getElementById("zoomPercentText").textContent = Math.round(currentZoom * 100) + "%";
    }

    function adjustZoom(delta) {
      currentZoom = Math.min(maxZoom, Math.max(minZoom, currentZoom + delta));
      updateZoomDisplay();
    }

    function setZoomMode(mode) {
      const img = document.getElementById("modalImg");
      const wrapper = document.getElementById("modalImgWrapper");
      const scrollArea = document.getElementById("modalScrollArea");

      if (mode === 'fitWidth') {
        wrapper.style.width = "100%";
        img.style.width = "100%";
        img.style.maxHeight = "none";
        currentZoom = 1.0;
        document.getElementById("zoomPercentText").textContent = "LEBAR";
      } else if (mode === 'fitHeight') {
        wrapper.style.width = "auto";
        img.style.width = "auto";
        img.style.maxHeight = "72vh";
        currentZoom = 1.0;
        document.getElementById("zoomPercentText").textContent = "TINGGI";
      } else {
        wrapper.style.width = "auto";
        img.style.maxHeight = "none";
        currentZoom = 1.0;
        updateZoomDisplay();
      }
      scrollArea.scrollTop = 0;
    }

    function renderModalCard(cardElem) {
      if (!isGateDismissed) return;
      const scrollArea = document.getElementById("modalScrollArea");
      if (scrollArea) scrollArea.scrollTop = 0;

      const isPhoto = cardElem.dataset.isPhoto === 'true';
      const isImage = ['png', 'jpg', 'jpeg', 'webp'].includes(cardElem.dataset.ext);
      const secKey = cardElem.dataset.secureKey;
      const secUrls = secKey ? getSecureAssetUrls(secKey) : null;
      const srcUrl = isPhoto ? getSecurePhotoUrl() : cardElem.dataset.src;

      if (isImage) {
        const finalThumbUrl = (secUrls && secUrls.type === 'image') ? secUrls.directUrl : srcUrl;
        loadedImagesCache.add(finalThumbUrl);
        const cardThumb = cardElem.querySelector('.card-thumb');
        const img = cardThumb.querySelector('.card-thumb-image');
        if (!img.src) img.src = finalThumbUrl;
        cardThumb.classList.add('is-loaded');
      }

      const modalImg = document.getElementById("modalImg");
      const modalTitle = document.getElementById("modalTitle");
      const modalDesc = document.getElementById("modalDesc");
      const downloadBtn = document.getElementById("modalDownloadBtn");
      const imgWrapper = document.getElementById("modalImgWrapper");
      const embedWrapper = document.getElementById("modalEmbedWrapper");
      const embedIframe = document.getElementById("modalEmbedIframe");
      const embedLoader = document.getElementById("modalEmbedLoader");
      const imgLoader = document.getElementById("modalImgLoader");
      const zoomControls = document.getElementById("modalZoomControls");

      modalTitle.textContent = cardElem.dataset.title;
      modalDesc.innerHTML = 'Berkas: ' + cardElem.dataset.title + ' &bull; ' + cardElem.dataset.domain;

      if (secUrls && (secUrls.type === 'document' || secUrls.type === 'embed_drive' || secUrls.type === 'folder')) {
        imgWrapper.style.display = "none";
        if (imgLoader) imgLoader.style.display = "none";
        embedWrapper.style.display = "block";
        if (zoomControls) zoomControls.style.display = "none";

        const loaderTitle = document.getElementById("modalEmbedLoaderTitle");
        const loaderSub = document.getElementById("modalEmbedLoaderSub");

        if (secUrls.driveType === "doc" || secUrls.type === "document") {
          if (loaderTitle) loaderTitle.textContent = "Memuat Pratinjau Dokumen...";
          if (loaderSub) loaderSub.innerHTML = "Menghubungkan ke Google Docs &bull; Harap tunggu sebentar";
        } else {
          if (loaderTitle) loaderTitle.textContent = "Memuat Pratinjau Berkas Drive...";
          if (loaderSub) loaderSub.innerHTML = "Menghubungkan ke Google Drive &bull; Harap tunggu sebentar";
        }

        if (embedLoader) embedLoader.style.display = "flex";
        
        embedIframe.onload = function() {
          if (embedLoader) embedLoader.style.display = "none";
        };

        embedIframe.src = secUrls.embedUrl;

        downloadBtn.href = secUrls.viewUrl;
        downloadBtn.target = "_blank";
        downloadBtn.removeAttribute("download");
        downloadBtn.innerHTML = (secUrls.driveType === 'doc' || secUrls.type === 'document') ? ICON_LINK + " Buka di Google Docs" : ICON_LINK + " Buka di Google Drive";
      } else {
        embedWrapper.style.display = "none";
        embedIframe.src = "";
        if (embedLoader) embedLoader.style.display = "none";
        if (zoomControls) zoomControls.style.display = "flex";

        if (scrollArea) scrollArea.scrollTop = 0;

        if (imgLoader) imgLoader.style.display = "flex";
        imgWrapper.style.display = "none";
        modalImg.style.opacity = "0";

        const onImageReady = () => {
          if (imgLoader) imgLoader.style.display = "none";
          imgWrapper.style.display = "inline-block";
          modalImg.style.opacity = "1";
          setZoomMode('fitWidth');
          if (scrollArea) scrollArea.scrollTop = 0;
        };

        modalImg.onload = onImageReady;
        modalImg.onerror = () => {
          safeImageError(modalImg, 'PREVIEW ASSET');
          onImageReady();
        };

        const targetSrc = (isPhoto || (secUrls && secUrls.type === 'image'))
          ? (secUrls ? secUrls.directUrl : getSecurePhotoUrl())
          : (isImage ? srcUrl : getFileThumbnail(cardElem.dataset.title, cardElem.dataset.ext, secKey));

        if (isPhoto || (secUrls && secUrls.type === 'image')) {
          downloadBtn.href = secUrls ? secUrls.viewUrl : getSecurePhotoDriveUrl();
          downloadBtn.target = "_blank";
          downloadBtn.removeAttribute("download");
          downloadBtn.innerHTML = ICON_LINK + " Buka di Google Drive";
        } else {
          downloadBtn.href = srcUrl;
          downloadBtn.target = "_self";
          downloadBtn.setAttribute("download", cardElem.dataset.title.replace(/[^a-zA-Z0-9_-]/g, "_") + "." + cardElem.dataset.ext);
          downloadBtn.innerHTML = ICON_DL + " Unduh Berkas";
        }

        if (modalImg.src === targetSrc && modalImg.complete && modalImg.naturalWidth > 0) {
          onImageReady();
        } else {
          modalImg.src = targetSrc;
        }
      }

      const badge = document.getElementById("modalCounterBadge");
      const activeList = filteredCardNodes.length > 0 ? filteredCardNodes : allCardNodes;
      if (badge && activeList.length > 0) {
        badge.textContent = `${currentModalIndex + 1} / ${activeList.length}`;
      }
    }

    async function openModalByCard(cardElem, event) {
      if (!isGateDismissed) return;
      if (event && !isHumanInteraction(event)) return;
      if (!checkRateLimit()) return;

      const activeList = filteredCardNodes.length > 0 ? filteredCardNodes : allCardNodes;
      currentModalIndex = activeList.indexOf(cardElem);
      if (currentModalIndex === -1) currentModalIndex = 0;

      const scrollArea = document.getElementById("modalScrollArea");
      if (scrollArea) scrollArea.scrollTop = 0;

      renderModalCard(activeList[currentModalIndex]);

      const modal = document.getElementById("previewModal");
      modal.classList.add("active");
      document.body.style.overflow = "hidden";
    }

    function navigateModal(direction) {
      if (!isGateDismissed || !checkRateLimit()) return;
      const activeList = filteredCardNodes.length > 0 ? filteredCardNodes : allCardNodes;
      if (!activeList || activeList.length === 0) return;

      currentModalIndex += direction;
      if (currentModalIndex < 0) currentModalIndex = activeList.length - 1;
      else if (currentModalIndex >= activeList.length) currentModalIndex = 0;

      const scrollArea = document.getElementById("modalScrollArea");
      if (scrollArea) scrollArea.scrollTop = 0;

      renderModalCard(activeList[currentModalIndex]);
    }

    function closeModal() {
      const modal = document.getElementById("previewModal");
      modal.classList.remove("active");
      document.body.style.overflow = "";
      const embedIframe = document.getElementById("modalEmbedIframe");
      if (embedIframe) embedIframe.src = "";
      const embedLoader = document.getElementById("modalEmbedLoader");
      if (embedLoader) embedLoader.style.display = "none";
      const imgLoader = document.getElementById("modalImgLoader");
      if (imgLoader) imgLoader.style.display = "none";
      const imgWrapper = document.getElementById("modalImgWrapper");
      if (imgWrapper) imgWrapper.style.display = "inline-block";
      const scrollArea = document.getElementById("modalScrollArea");
      if (scrollArea) scrollArea.scrollTop = 0;
    }

    function closeModalOnOutside(event) {
      if (event.target.id === "previewModal") closeModal();
    }

    document.getElementById("modalScrollArea").addEventListener("wheel", function(e) {
      if (e.ctrlKey) {
        e.preventDefault();
        adjustZoom(e.deltaY < 0 ? 0.2 : -0.2);
      }
    }, { passive: false });

    document.addEventListener("keydown", function(e) {
      const modal = document.getElementById("previewModal");
      if (modal && modal.classList.contains("active")) {
        if (e.key === "Escape") {
          closeModal();
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          navigateModal(-1);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          navigateModal(1);
        }
      }
    });

    function switchMainTab(tab) {
      if (!isGateDismissed || !_obfDict) return;
      assembleFullName();
      const showcaseView = document.getElementById("showcaseView");
      const cvView = document.getElementById("cvView");
      const btnShowcase = document.getElementById("tabBtnShowcase");
      const btnCV = document.getElementById("tabBtnCV");

      if (tab === "cv") {
        loadCvAssets();
        syncHeroVisuals();
        showcaseView.style.display = "none";
        cvView.classList.add("active");
        btnCV.classList.add("active");
        btnShowcase.classList.remove("active");
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        cvView.classList.remove("active");
        showcaseView.style.display = "block";
        btnShowcase.classList.add("active");
        btnCV.classList.remove("active");
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }

    function toggleDarkMode() {
      const html = document.documentElement;
      const current = html.getAttribute("data-theme");
      const nextTheme = current === "dark" ? "light" : "dark";
      html.setAttribute("data-theme", nextTheme);
      document.getElementById("themeToggleBtn").innerHTML = nextTheme === "dark" ? "&#9728;&#65039;" : "&#127769;";
      localStorage.setItem("user-theme-pref", nextTheme);
    }

    function switchTheme(theme) {
      const body = document.body;
      const btnDev = document.getElementById("btnModeDev");
      const btnATS = document.getElementById("btnModeATS");

      if (theme === 'ats') {
        body.classList.remove('mode-dev');
        body.classList.add('mode-ats');
        btnATS.classList.add('active');
        btnDev.classList.remove('active');
        document.title = "CV_" + getObfText('fs_nm') + "_ATS";
      } else {
        body.classList.remove('mode-ats');
        body.classList.add('mode-dev');
        btnDev.classList.add('active');
        btnATS.classList.remove('active');
        document.title = "Portofolio";
      }
    }

    function toggleElement(target) {
      const body = document.body;
      if (target === 'photo') {
        body.classList.toggle('hide-photo');
        const btn = document.getElementById('btnTogglePhoto');
        btn.innerHTML = body.classList.contains('hide-photo')
          ? 'Tampilkan foto'
          : 'Sembunyikan foto';
      } else if (target === 'qr') {
        body.classList.toggle('hide-qr');
        const btn = document.getElementById('btnToggleQR');
        btn.innerHTML = body.classList.contains('hide-qr')
          ? 'Tampilkan QR'
          : 'Sembunyikan QR';
      }
    }


    function openAtsPreview() {
      if (!isGateDismissed) return;
      loadCvAssets();
      const src = document.getElementById('cvRoot');
      const body = document.getElementById('atsBody');
      if (!src || !body) return;
      const clone = src.cloneNode(true);
      body.innerHTML = '';
      body.appendChild(clone);
      document.getElementById('atsModal').classList.add('open');
      document.body.classList.add('ats-open');
      document.body.classList.remove('mode-dev');
      body.scrollTop = 0;
    }

    function closeAtsPreview() {
      const m = document.getElementById('atsModal');
      if (m) m.classList.remove('open');
      document.body.classList.remove('ats-open');
      document.body.classList.add('mode-dev');
    }

    function printAtsPreview() {
      document.body.classList.add('print-ats');
      window.print();
    }

    window.addEventListener('afterprint', () => document.body.classList.remove('print-ats'));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAtsPreview(); });
    window.openAtsPreview = openAtsPreview;
    window.closeAtsPreview = closeAtsPreview;
    window.printAtsPreview = printAtsPreview;


    function renderFilterChips() {
      const wrap = document.getElementById('filterChips');
      if (!wrap) return;
      wrap.innerHTML = '';
      const defs = [
        { key: 'company', sel: 'filterCompanySelect', label: 'Perusahaan', all: 'Semua perusahaan', search: 'Cari perusahaan...', set: selectedCompanies },
        { key: 'fn', sel: 'filterFunctionSelect', label: 'Fungsi', all: 'Semua fungsi', search: 'Cari fungsi...', set: selectedFunctions }
      ];
      const row = document.createElement('div');
      row.className = 'ms-row';
      defs.forEach(d => {
        const sel = document.getElementById(d.sel);
        d.opts = sel ? [...sel.options].filter(o => o.value !== 'all') : [];
        const box = document.createElement('div');
        box.className = 'ms';
        box.dataset.key = d.key;
        box.innerHTML = `
          <button type="button" class="ms-trigger" aria-haspopup="listbox" aria-expanded="false">
            <span class="ms-kicker">${d.label}</span>
            <span class="ms-value"></span>
            <svg class="ms-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
          </button>
          <div class="ms-panel" role="listbox" aria-multiselectable="true">
            <div class="ms-panel-head">
              <input type="search" class="ms-search" placeholder="${d.search}" autocomplete="off">
              <div class="ms-actions">
                <button type="button" class="ms-all">Pilih semua</button>
                <button type="button" class="ms-none">Kosongkan</button>
              </div>
            </div>
            <ul class="ms-list"></ul>
          </div>`;
        const ul = box.querySelector('.ms-list');
        d.opts.forEach(o => {
          const li = document.createElement('li');
          const lab = document.createElement('label');
          lab.className = 'ms-item';
          lab.innerHTML = '<input type="checkbox"><span class="ms-text"></span>';
          const inp = lab.querySelector('input');
          inp.value = o.value;
          lab.querySelector('.ms-text').innerHTML = o.innerHTML;
          inp.addEventListener('change', () => {
            if (inp.checked) d.set.add(o.value); else d.set.delete(o.value);
            onMsChange();
          });
          li.appendChild(lab);
          ul.appendChild(li);
        });
        box.querySelector('.ms-trigger').addEventListener('click', e => { e.stopPropagation(); toggleMs(box); });
        box.querySelector('.ms-panel').addEventListener('click', e => e.stopPropagation());
        const search = box.querySelector('.ms-search');
        search.addEventListener('input', () => {
          const q = search.value.toLowerCase().trim();
          ul.querySelectorAll('li').forEach(li => { li.hidden = !!q && !li.textContent.toLowerCase().includes(q); });
        });
        box.querySelector('.ms-all').addEventListener('click', () => { d.opts.forEach(o => d.set.add(o.value)); onMsChange(); });
        box.querySelector('.ms-none').addEventListener('click', () => { d.set.clear(); onMsChange(); });
        d.box = box;
        row.appendChild(box);
      });
      wrap.appendChild(row);
      const tags = document.createElement('div');
      tags.className = 'ms-tags';
      tags.id = 'msTags';
      wrap.appendChild(tags);
      MS_DEFS = defs;
      syncFilterChips();
    }

    function syncFilterChips() {
      if (!MS_DEFS.length) return;
      MS_DEFS.forEach(d => {
        const n = d.set.size;
        const value = d.box.querySelector('.ms-value');
        if (n === 0) value.textContent = d.all;
        else if (n === 1) {
          const only = d.opts.find(o => d.set.has(o.value));
          value.textContent = only ? only.textContent.trim() : "1 dipilih";
        } else value.textContent = n + " dipilih";
        d.box.classList.toggle('has-value', n > 0);
        d.box.querySelectorAll('.ms-item').forEach(l => {
          const inp = l.querySelector('input');
          const on = d.set.has(inp.value);
          inp.checked = on;
          l.classList.toggle('checked', on);
        });
      });
      const tags = document.getElementById('msTags');
      if (!tags) return;
      tags.innerHTML = '';
      MS_DEFS.forEach(d => d.opts.filter(o => d.set.has(o.value)).forEach(o => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ms-tag';
        b.innerHTML = '<span class="ms-tag-kind"></span><span class="ms-tag-text"></span><span class="ms-tag-x" aria-hidden="true">&times;</span>';
        b.querySelector('.ms-tag-kind').textContent = d.label;
        b.querySelector('.ms-tag-text').innerHTML = o.innerHTML;
        b.setAttribute('aria-label', 'Hapus ' + d.label + ' ' + o.textContent.trim());
        b.addEventListener('click', () => { d.set.delete(o.value); onMsChange(); });
        tags.appendChild(b);
      }));
    }

    function toggleMs(box) {
      const willOpen = !box.classList.contains('open');
      document.querySelectorAll('.ms.open').forEach(b => {
        b.classList.remove('open');
        b.querySelector('.ms-trigger').setAttribute('aria-expanded', 'false');
      });
      if (willOpen) {
        box.classList.add('open');
        box.querySelector('.ms-trigger').setAttribute('aria-expanded', 'true');
        const s = box.querySelector('.ms-search');
        if (s) s.focus();
      }
    }

    function onMsChange() {
      syncFilterChips();
      executeFilter();
    }

    document.addEventListener('click', e => {
      if (!e.target.closest('.ms')) document.querySelectorAll('.ms.open').forEach(b => b.classList.remove('open'));
    });

    document.addEventListener('change', e => { if (e.target.tagName === 'SELECT') syncFilterChips(); });
    document.addEventListener('click', e => { if (e.target.closest('.btn-ghost') && e.target.closest('.filter-top')) setTimeout(syncFilterChips, 0); });
    document.addEventListener('keydown', e => {
      if (e.key === '/' && isGateDismissed && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
        const s = document.getElementById('projectSearchInput');
        if (s && document.getElementById('showcaseView').style.display !== 'none') { e.preventDefault(); s.focus(); }
      }
    });
    window.renderFilterChips = renderFilterChips;

    function goPortfolio() {
      switchMainTab('showcase');
      setTimeout(() => {
        const f = document.querySelector('.filter-panel');
        if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    }
    window.goPortfolio = goPortfolio;

    window.addEventListener('beforeprint', loadCvAssets);

    document.addEventListener("DOMContentLoaded", () => {
      initDomMutationNoise();

      document.getElementById('projectGrid').addEventListener('click', function(e) {
        if (!isGateDismissed) return;
        const card = e.target.closest('.card-item');
        if (!card) return;

        const previewBtn = card.querySelector('.btn-preview');
        const thumb = card.querySelector('.card-thumb');
        const clickedPreview = previewBtn !== null && previewBtn.contains(e.target);
        const clickedThumb = thumb !== null && thumb.contains(e.target);

        if (e.target.classList.contains('btn-load-single')) {
          e.stopPropagation();
          loadSingleThumb(card);
        } else if (clickedPreview || clickedThumb) {
          openModalByCard(card, e);
        }
      });

      const savedTheme = localStorage.getItem("user-theme-pref") || "light";
      document.documentElement.setAttribute("data-theme", savedTheme);
      document.getElementById("themeToggleBtn").innerHTML = savedTheme === "dark" ? "&#9728;&#65039;" : "&#127769;";

      if (!syncGateLockState()) {
        const pwdInput = document.getElementById("gatePasswordInput");
        if (pwdInput) pwdInput.focus();
      }
    });

    function cleanPlainText(str) {
      return (str || "")
        .replace(/\u00A0/g, " ")
        .replace(/\s+/g, " ")
        .replace(/\s+([,.;:!?])/g, "$1")
        .replace(/[,;:]+\s*\./g, ".")
        .replace(/\.{2,}/g, ".")
        .replace(/:{2,}/g, ":")
        .trim();
    }

    function capitalizeFirst(str) {
      const s = cleanPlainText(str);
      if (!s) return "";
      if (/^[a-z][A-Z]/.test(s)) return s;
      return s.charAt(0).toUpperCase() + s.slice(1);
    }

    function ensureSentenceEnd(str) {
      const s = capitalizeFirst((str || "").replace(/[,;:\s]+$/, ""));
      if (!s) return "";
      return /[.!?]$/.test(s) ? s : s + ".";
    }

    function getSectionMaxLimit(btn, defaultLimit) {
      const group = btn ? btn.closest(".cv-copy-group") : null;
      const input = group ? group.querySelector(".cv-limit-input") : null;
      if (input && input.value !== "") {
        const parsed = parseInt(input.value, 10);
        if (!isNaN(parsed) && parsed > 0) return parsed;
      }
      return defaultLimit;
    }

    function buildRingkasanSummary(summaryBoxEl, maxChars) {
      if (!summaryBoxEl) return "";
      const sentEls = Array.from(summaryBoxEl.querySelectorAll(".sum-sent"));
      if (sentEls.length === 0) {
        return ensureSentenceEnd(cleanPlainText(summaryBoxEl.textContent).slice(0, maxChars));
      }

      const sentLevels = sentEls.map(sentEl => {
        const kw1List = Array.from(sentEl.querySelectorAll(".kw1")).map(el => cleanPlainText(el.textContent)).filter(Boolean);
        const allKwList = Array.from(sentEl.querySelectorAll(".kw1, .kw2")).map(el => cleanPlainText(el.textContent)).filter(Boolean);
        const fullSent = ensureSentenceEnd(sentEl.textContent);

        const l0 = kw1List.length > 0 ? ensureSentenceEnd(kw1List[0]) : fullSent;
        const l1 = kw1List.length > 0 ? ensureSentenceEnd(kw1List.join(", ")) : fullSent;
        const l2 = allKwList.length > 0 ? ensureSentenceEnd(allKwList.join(", ")) : fullSent;
        const l3 = fullSent;
        return [l0, l1, l2, l3];
      });

      const levels = sentLevels.map(() => 0);
      let bestText = sentLevels.map(s => s[0]).join(" ");

      for (let targetLvl = 1; targetLvl <= 3; targetLvl++) {
        for (let i = 0; i < sentLevels.length; i++) {
          const prev = levels[i];
          if (prev >= targetLvl || sentLevels[i][targetLvl] === sentLevels[i][prev]) continue;
          levels[i] = targetLvl;
          const candidate = sentLevels.map((s, idx) => s[levels[idx]]).join(" ");
          if (candidate.length <= maxChars) {
            bestText = candidate;
          } else {
            levels[i] = prev;
          }
        }
      }

      if (bestText.length > maxChars) {
        const safeSlice = bestText.slice(0, Math.max(1, maxChars - 1)).replace(/[,;:\s]+\S*$/, "");
        return ensureSentenceEnd(safeSlice || bestText.slice(0, Math.max(1, maxChars - 1)));
      }
      return bestText;
    }

    function getBulletLevels(li) {
      const codeTag = li.querySelector(".code-tag");
      const rawTag = codeTag ? cleanPlainText(codeTag.textContent).replace(/:+$/, "") : "";
      const cleanTag = capitalizeFirst(rawTag);
      const kw1List = Array.from(li.querySelectorAll(".kw1")).map(el => cleanPlainText(el.textContent)).filter(Boolean);
      const allKwList = Array.from(li.querySelectorAll(".kw1, .kw2")).map(el => cleanPlainText(el.textContent)).filter(Boolean);
      const fullText = ensureSentenceEnd(li.textContent);

      if (kw1List.length === 0) {
        return [cleanTag || fullText, fullText, fullText, fullText, fullText];
      }

      const kw1Body = capitalizeFirst(kw1List.join(", "));
      const allKwBody = capitalizeFirst(allKwList.join(", "));

      const l0 = ensureSentenceEnd(kw1List[0]);
      const l1 = ensureSentenceEnd(kw1Body);
      const l2 = cleanTag ? ensureSentenceEnd(`${cleanTag}: ${kw1Body}`) : l1;
      const l3 = cleanTag ? ensureSentenceEnd(`${cleanTag}: ${allKwBody}`) : ensureSentenceEnd(allKwBody);
      const l4 = fullText;

      return [l0, l1, l2, l3, l4];
    }

    function collectBlockStructure(blockEl) {
      const sections = [];
      const isStackBlock = blockEl.classList.contains("stack-period-block");

      if (isStackBlock) {
        const subTitleEl = blockEl.querySelector(".stack-role-title > span:first-child");
        const subPeriodEl = blockEl.querySelector(".stack-badge");
        const parentCard = blockEl.closest(".role-card");
        const companyEl = parentCard ? parentCard.querySelector(".job-company") : null;

        const title = cleanPlainText(subTitleEl ? subTitleEl.textContent : "");
        const company = cleanPlainText(companyEl ? companyEl.textContent : "");
        const period = cleanPlainText(subPeriodEl ? subPeriodEl.textContent : "");
        const header = `${title}${company ? " - " + company : ""}${period ? " (" + period + ")" : ""}`;

        const items = Array.from(blockEl.querySelectorAll(".feature-list > li")).map(getBulletLevels);
        sections.push({ header, items });
        return sections;
      }

      const posEl = blockEl.querySelector(".job-position");
      const compEl = blockEl.querySelector(".job-company");
      const perEl = blockEl.querySelector(".job-period");
      const pos = cleanPlainText(posEl ? posEl.textContent : "");
      const comp = cleanPlainText(compEl ? compEl.textContent : "");
      const per = cleanPlainText(perEl ? perEl.textContent : "");
      const mainHeader = (pos || comp) ? `${pos}${comp ? " - " + comp : ""}${per ? " (" + per + ")" : ""}` : "";

      const nestedStacks = blockEl.querySelectorAll(":scope > .career-stack > .stack-period-block");
      if (nestedStacks.length > 0) {
        nestedStacks.forEach((subBlock, idx) => {
          const subTitleEl = subBlock.querySelector(".stack-role-title > span:first-child");
          const subPeriodEl = subBlock.querySelector(".stack-badge");
          const subHeader = `[${cleanPlainText(subTitleEl ? subTitleEl.textContent : "")} | ${cleanPlainText(subPeriodEl ? subPeriodEl.textContent : "")}]`;
          const fullHeader = idx === 0 && mainHeader ? `${mainHeader}\n${subHeader}` : subHeader;
          const items = Array.from(subBlock.querySelectorAll(".feature-list > li")).map(getBulletLevels);
          sections.push({ header: fullHeader, items });
        });
      } else {
        const items = Array.from(blockEl.querySelectorAll(".feature-list > li")).map(getBulletLevels);
        sections.push({ header: mainHeader, items });
      }

      return sections;
    }

    function renderSectionsWithLevels(sections, levelMatrix) {
      const blocks = [];
      sections.forEach((sec, sIdx) => {
        const lines = [];
        if (sec.header) lines.push(sec.header);
        sec.items.forEach((levels, iIdx) => {
          const lvl = levelMatrix[sIdx][iIdx];
          lines.push(`- ${levels[lvl]}`);
        });
        blocks.push(lines.join("\n"));
      });
      return blocks.join("\n\n");
    }

    function buildSectionsText(sections, mode, maxChars) {
      if (mode === "full") {
        const fullMatrix = sections.map(sec => sec.items.map(() => 4));
        return renderSectionsWithLevels(sections, fullMatrix);
      }

      const levelMatrix = sections.map(sec => sec.items.map(() => 0));
      let currentText = renderSectionsWithLevels(sections, levelMatrix);

      for (let targetLvl = 1; targetLvl <= 4; targetLvl++) {
        for (let sIdx = 0; sIdx < sections.length; sIdx++) {
          for (let iIdx = 0; iIdx < sections[sIdx].items.length; iIdx++) {
            const prevLvl = levelMatrix[sIdx][iIdx];
            if (prevLvl >= targetLvl) continue;
            if (sections[sIdx].items[iIdx][targetLvl] === sections[sIdx].items[iIdx][prevLvl]) continue;

            levelMatrix[sIdx][iIdx] = targetLvl;
            const candidateText = renderSectionsWithLevels(sections, levelMatrix);
            if (candidateText.length <= maxChars) {
              currentText = candidateText;
            } else {
              levelMatrix[sIdx][iIdx] = prevLvl;
            }
          }
        }
      }

      // Jika user memasukkan batas super kecil di bawah total Level 0, padatkan tiap baris secara proporsional tanpa membuang baris
      if (currentText.length > maxChars) {
        const headersLen = sections.reduce((acc, s) => acc + (s.header ? s.header.length + 2 : 0), 0);
        const totalItems = sections.reduce((acc, s) => acc + s.items.length, 0);
        const perItemBudget = Math.max(12, Math.floor((maxChars - headersLen) / Math.max(1, totalItems)) - 4);

        const compactBlocks = sections.map(sec => {
          const lines = [];
          if (sec.header) lines.push(sec.header);
          sec.items.forEach(levels => {
            let txt = levels[0].replace(/\.$/, "");
            if (txt.length > perItemBudget) {
              txt = txt.slice(0, perItemBudget).replace(/[,;:\s]+\S*$/, "") || txt.slice(0, perItemBudget);
            }
            lines.push(`- ${ensureSentenceEnd(txt)}`);
          });
          return lines.join("\n");
        });
        currentText = compactBlocks.join("\n\n");
      }

      return currentText;
    }

    async function writeTextToClipboard(text) {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return;
      }
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;left:-9999px;top:-9999px;opacity:0;";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }

    function flashCopiedButton(btn, charCount) {
      if (!btn) return;
      if (!btn.dataset.origHtml) {
        btn.dataset.origHtml = btn.innerHTML;
      }
      clearTimeout(btn._copyTimer);
      btn.classList.add("is-copied");
      const countLabel = typeof charCount === "number" ? ` (${charCount} kar)` : "";
      btn.innerHTML = `&#10003; Tersalin${countLabel}`;
      btn._copyTimer = setTimeout(() => {
        btn.classList.remove("is-copied");
        btn.innerHTML = btn.dataset.origHtml;
      }, 2200);
    }

    async function copyCvSection(btn, sectionType) {
      if (!isGateDismissed) return;
      let textToCopy = "";

      if (sectionType === "summary-full") {
        const box = document.querySelector("#cvRoot .summary-box");
        textToCopy = cleanPlainText(box ? box.textContent : "");
      } else if (sectionType === "summary-ringkas") {
        const box = document.querySelector("#cvRoot .summary-box");
        const limit = getSectionMaxLimit(btn, 700);
        textToCopy = buildRingkasanSummary(box, limit);
      } else if (sectionType === "all-experience-full" || sectionType === "all-experience-summary") {
        const mode = sectionType.endsWith("summary") ? "summary" : "full";
        const limit = getSectionMaxLimit(btn, 2000);
        const cards = document.querySelectorAll("#cvRoot .role-card");
        const allSections = [];
        cards.forEach(card => {
          allSections.push(...collectBlockStructure(card));
        });
        textToCopy = buildSectionsText(allSections, mode, limit);
      }

      if (!textToCopy) return;
      await writeTextToClipboard(textToCopy);
      flashCopiedButton(btn, textToCopy.length);
    }

    async function copyJobdesk(btn, mode) {
      if (!isGateDismissed) return;
      const targetBlock = btn.closest(".stack-period-block") || btn.closest(".role-card");
      if (!targetBlock) return;

      const limit = getSectionMaxLimit(btn, 2000);
      const sections = collectBlockStructure(targetBlock);
      const textToCopy = buildSectionsText(sections, mode || "full", limit);
      if (!textToCopy) return;
      await writeTextToClipboard(textToCopy);
      flashCopiedButton(btn, textToCopy.length);
    }

    function updateGithubPassDisplay(val) {
      const itemEl = document.getElementById("contactGithubPassItem");
      const textEl = document.getElementById("contactGithubPassText");
      if (!itemEl || !textEl) return;

      const trimmed = (val || "").trim();
      if (!trimmed) {
        textEl.textContent = "";
        itemEl.style.display = "none";
      } else {
        textEl.textContent = trimmed;
        itemEl.style.display = "inline-flex";
      }
    }

    function clearGithubPassInput() {
      const input = document.getElementById("cvGithubPassInput");
      if (input) {
        input.value = "";
        input.focus();
      }
      updateGithubPassDisplay("");
    }

    window.addEventListener("DOMContentLoaded", () => {
      const passInput = document.getElementById("cvGithubPassInput");
      if (passInput) passInput.value = "";
      updateGithubPassDisplay("");
    });

    function togglePassVisibility() {
      const i = document.getElementById("gatePasswordInput");
      const b = document.getElementById("gateEyeBtn");
      if (!i) return;
      const show = i.type === "password";
      i.type = show ? "text" : "password";
      if (b) {
        b.classList.toggle("on", show);
        b.setAttribute("aria-pressed", String(show));
        b.setAttribute("aria-label", show ? "Sembunyikan password" : "Tampilkan password");
      }
      i.focus();
    }
    function toggleFilterPanel() {
      const body = document.getElementById("filterBody");
      const btn = document.getElementById("filterToggleBtn");
      if (!body) return;
      const hide = !body.classList.contains("is-collapsed");
      body.classList.toggle("is-collapsed", hide);
      if (btn) {
        btn.textContent = hide ? "Tampilkan filter" : "Sembunyikan";
        btn.setAttribute("aria-expanded", String(!hide));
      }
    }
    // Tinggi navbar dipakai sebagai offset sticky filter
    function syncNavHeight() {
      const nav = document.querySelector(".navbar");
      if (nav) document.documentElement.style.setProperty("--nav-h", nav.offsetHeight + "px");
    }
    syncNavHeight();
    window.addEventListener("resize", syncNavHeight);
    // Di layar kecil, panel filter mulai dalam kondisi tersembunyi agar tidak memakan layar
    if (window.matchMedia("(max-width: 768px)").matches) {
      const body = document.getElementById("filterBody");
      const btn = document.getElementById("filterToggleBtn");
      if (body) body.classList.add("is-collapsed");
      if (btn) { btn.textContent = "Tampilkan filter"; btn.setAttribute("aria-expanded", "false"); }
    }
    // ===== PATCH 6: zoom bar bisa dilipat di mobile =====
    function toggleZoomBar() {
      const bar = document.getElementById("modalZoomControls");
      const btn = document.getElementById("modalZoomToggle");
      if (!bar) return;
      const open = bar.classList.toggle("open");
      if (btn) btn.setAttribute("aria-expanded", String(open));
    }
    window.toggleZoomBar = toggleZoomBar;

    // ===== PATCH 9: form sandi jadi modal saat keyboard HP aktif, kembali ke card saat keyboard tertutup (termasuk tombol back) =====
    (function initGateKeyboardMode() {
      const overlay = document.getElementById("welcomeGateOverlay");
      const input = document.getElementById("gatePasswordInput");
      if (!overlay || !input) return;
      const vv = window.visualViewport;
      const mq = window.matchMedia("(max-width: 768px)");
      let baseH = vv ? vv.height : window.innerHeight;
      let focused = false;
      let kbWasOpen = false;

      function currentHeight() {
        return vv ? vv.height : window.innerHeight;
      }
      function keyboardOpen() {
        return (baseH - currentHeight()) > 120;
      }
      function sync() {
        if (!document.getElementById("welcomeGateOverlay")) return;
        if (!mq.matches) { overlay.classList.remove("gate-kb"); kbWasOpen = false; return; }
        const h = currentHeight();
        if (!focused && h > baseH) baseH = h; // simpan tinggi penuh saat keyboard tertutup
        const kbNow = keyboardOpen();
        // Aktifkan mode ringkas segera saat fokus di mobile (aman untuk browser seperti DuckDuckGo yang tidak mengecilkan visualViewport)
        overlay.classList.toggle("gate-kb", focused || kbNow);
        if (focused) overlay.scrollTop = 0;
        // Keyboard baru saja tertutup (mis. tombol back) saat kolom sandi masih fokus: lepas fokus agar card kembali normal
        if (kbWasOpen && !kbNow && focused && document.activeElement === input) {
          input.blur();
        }
        kbWasOpen = kbNow;
      }
      input.addEventListener("focus", () => {
        focused = true;
        sync();
        setTimeout(sync, 300); // tunggu keyboard muncul
      });
      input.addEventListener("blur", () => {
        focused = false;
        kbWasOpen = false;
        setTimeout(sync, 50);
      });
      if (vv) {
        vv.addEventListener("resize", sync);
        vv.addEventListener("scroll", sync);
      }
      window.addEventListener("resize", sync);
      window.addEventListener("orientationchange", () => { baseH = vv ? vv.height : window.innerHeight; sync(); });
    })();

    window.togglePassVisibility = togglePassVisibility;
    window.toggleFilterPanel = toggleFilterPanel;
    window.dismissWelcomeGate = dismissWelcomeGate;
    window.closeSecurityNotice = closeSecurityNotice;
    window.switchMainTab = switchMainTab;
    window.toggleDarkMode = toggleDarkMode;
    window.handleSearchInput = handleSearchInput;
    window.clearSearchInput = clearSearchInput;
    window.resetAllFilters = resetAllFilters;
    window.switchTheme = switchTheme;
    window.toggleElement = toggleElement;
    window.navigateModal = navigateModal;
    window.adjustZoom = adjustZoom;
    window.setZoomMode = setZoomMode;
    window.closeModal = closeModal;
    window.closeModalOnOutside = closeModalOnOutside;
    window.copyCvSection = copyCvSection;
    window.copyJobdesk = copyJobdesk;
    window.updateGithubPassDisplay = updateGithubPassDisplay;
    window.clearGithubPassInput = clearGithubPassInput;
})();