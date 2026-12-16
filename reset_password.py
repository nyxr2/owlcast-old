#!/usr/bin/env python3
"""Force-set a local Nyxhost account's password directly in owlcast.db.
Usage: python reset_password.py email@example.com 'new-password'
Use this when typing/pasting a generated password on a phone keeps failing
(autocapitalize / autocorrect mangling it) - this writes the hash straight
into the DB with the exact bytes you pass on the command line, no browser involved.
"""
import sys
from pathlib import Path

if len(sys.argv) != 3:
    raise SystemExit("Usage: python reset_password.py email@example.com 'new-password'")

email, newpw = sys.argv[1].strip().lower(), sys.argv[2]
if len(newpw) < 8:
    raise SystemExit("Password must be at least 8 characters.")

sys.path.insert(0, str(Path(__file__).resolve().parent))
import local_backend as nb  # noqa: E402  (importing does not start the server - guarded by __main__)

db_path = Path(__file__).with_name("owlcast.db")
if not db_path.exists():
    raise SystemExit("owlcast.db not found. Start Nyxhost at least once first.")

conn = nb.db()
row = conn.execute("SELECT id FROM users WHERE lower(email)=lower(?)", (email,)).fetchone()
if not row:
    conn.close()
    raise SystemExit(f"No account found for {email}.")

conn.execute("UPDATE users SET password_hash=? WHERE id=?", (nb.pw_hash(newpw), row["id"]))
conn.commit()
conn.close()
print(f"Password reset for {email}. Log in with exactly: {newpw!r}")
