# QR Attendance System

Plain HTML + CSS + JavaScript front end with a Supabase (Postgres + Auth) back end. No build step.

| Page | Who uses it | What it does |
|---|---|---|
| `index.html` | Students | Sign up (full name, course, year, student ID) and receive a unique QR code |
| `scan.html` | Staff (login) | Scans QR codes with the device camera and stores attendance automatically |
| `admin.html` | Staff (login) | View / filter records, download CSV / Excel / PDF, manage students, set the AM/PM stamp |

## 1. Set up Supabase (about 5 minutes)

1. Create a free project at <https://supabase.com>.
2. Open **SQL Editor > New query**, paste all of `supabase/schema.sql`, and press **Run**.
3. Open **Authentication > Users > Add user**, create your staff login (email + password) and tick **Auto Confirm User**.
4. Back in the SQL Editor, make that user an admin (use your email):

   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'you@school.edu';
   ```

   Repeat for every staff member who should be able to scan or view records.
5. *(Recommended)* **Authentication > Sign In / Providers > Email**: turn off "Allow new users to sign up". Students never need an account; only the people you add manually do.
6. Open **Project Settings > API**, copy the **Project URL** and the **anon public** key, and paste them into `js/config.js`.

## 2. Run it

The camera only works on **HTTPS** or **localhost**.

- **Quick test on your computer:** in this folder run `python3 -m http.server 8000` and open <http://localhost:8000>.
- **Real use (phones, tablets):** upload the folder to any static host that gives you HTTPS, for example Netlify (drag and drop), Vercel, Cloudflare Pages or GitHub Pages. Then open `scan.html` on the scanning device.

## 3. How it works

1. **Student registers** on `index.html` and receives a QR (download as PNG). The QR contains a random secret token, not the student ID, so it cannot be guessed or forged.
2. **Staff signs in** on `scan.html`. The camera starts, and each recognized QR is recorded instantly with a beep and an on-screen confirmation. If a student has no QR, type the student ID instead.
3. **Duplicates are blocked.** A student is recorded once per day per session (AM and PM count separately), so holding a QR in front of the camera for a few seconds will not create extra rows.
4. **Admin** reviews the compiled data and downloads it.

### AM / PM time stamp

Every record stores the local date, a 12-hour time (for example `8:42:10 AM`) and an `AM` / `PM` session. You control how the session is decided, either from the **Scanner** page (Auto / AM / PM buttons) or **Admin > AM / PM Settings**:

- **Auto**: scans before the cutoff time (default 12:00 PM) are stamped AM, from the cutoff onward PM.
- **Always AM / Always PM**: manual override, useful for a morning-only or afternoon-only event, or when an AM session runs late.

You can also change the **cutoff time** and **time zone** (default `Asia/Manila`). The stamp is decided on the server, so a wrong device clock cannot change it.

### Downloads

On **Admin > Attendance**, filter by date range, session, course or name, then:

- **Download CSV**: opens in Excel / Google Sheets.
- **Download Excel (.xlsx)**: two sheets, `Attendance` (every record) and `Summary` (AM / PM counts per student).
- **Print / PDF**: choose "Save as PDF" in the print dialog.

## 4. Security notes

- The `anon` key in `config.js` is meant to be public. The Row Level Security rules in `schema.sql` are what protect the data: visitors can **only** register; everything else requires a signed-in account that is listed in the `admins` table.
- Never put the `service_role` key in this project.
- Registration is open to anyone with the link. If you need to restrict it, host the page privately or add a registration code check inside `register_student()`.
- A student who loses the QR cannot look it up (that would let anyone retrieve anyone's QR). Staff can open **Admin > Students > QR** to download it again or **Re-issue QR** to invalidate the old one.

## 5. Files

```
index.html          student registration + QR
scan.html           camera scanner (staff)
admin.html          records, students, settings, exports (staff)
css/style.css       all styling (light + dark, print styles)
js/config.js        <- paste your Supabase URL and anon key here
js/common.js        Supabase client, staff login gate, helpers
js/qr.js            QR drawing + PNG card download
js/register.js      registration logic
js/scan.js          camera scanning + attendance recording
js/admin.js         dashboard, filters, CSV / Excel / print
supabase/schema.sql tables, security rules, server functions
```

Libraries loaded from CDNs: supabase-js, qrcodejs, html5-qrcode, SheetJS.
