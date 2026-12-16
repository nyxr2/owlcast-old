#!/usr/bin/env python3
"""Promote an existing local Nyxhost account to admin."""
import sqlite3, sys
from pathlib import Path
if len(sys.argv)!=2:
    raise SystemExit("Usage: python make_admin.py email@example.com")
db=Path(__file__).with_name("owlcast.db")
if not db.exists(): raise SystemExit("owlcast.db not found. Start Nyxhost and create an account first.")
c=sqlite3.connect(db)
row=c.execute("SELECT id,email FROM users WHERE lower(email)=lower(?)",(sys.argv[1],)).fetchone()
if not row: raise SystemExit("Account not found.")
import uuid,datetime
c.execute("INSERT OR IGNORE INTO user_roles(id,user_id,role,created_at) VALUES(?,?,?,?)",(str(uuid.uuid4()),row[0],"admin",datetime.datetime.now(datetime.timezone.utc).isoformat()))
c.commit(); c.close()
print("Admin access granted to",row[1])
