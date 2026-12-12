import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Container,
  Grid,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import FavoriteIcon from '@mui/icons-material/Favorite';
import LoginIcon from '@mui/icons-material/Login';
import LogoutIcon from '@mui/icons-material/Logout';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  getIdTokenResult,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { Link as RouterLink, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { motion } from 'motion/react';
import { useLenis } from 'lenis/react';
import skiingPhoto from './assets/2054a7e9-5d16-4d14-b534-666dd2c1f1e4.jpg';
import snowboardPhoto from './assets/33e65d3c-9964-49dd-bbb7-8ef78d376844.jpg';
import mountainPhoto from './assets/6a3a3eee-1644-4338-a935-50c4e0fe8045.jpg';
import beachPhoto from './assets/96d9ac2b-d076-4de8-8e6f-61009e6f5516.jpg';
import lakesidePhoto from './assets/c6677703-2554-402c-856a-e16e8f0ea376.jpg';
import vineyardPhoto from './assets/fa4fb6ca-39ce-4bf9-8c0a-23a118f6c8d8.jpg';
import { auth, db, firebaseEnabled, googleProvider } from './lib/firebase';
import { wedding, weddingDayPhotos, type RecapPhoto } from './content/wedding';

type Status = 'idle' | 'saving' | 'saved' | 'error';
type LoadStatus = 'idle' | 'loading' | 'loaded' | 'error';
type GuestRecord = Record<string, unknown> & { id: string };
type InvitationGuest = { id: string; name: string };
type InvitationAdminRecord = GuestRecord & {
  partyName?: string;
  envelopeName?: string;
  guests?: InvitationGuest[];
  address?: {
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    zip?: string;
  };
  counts?: {
    kids?: number | null;
    invitedPeople?: number | null;
    potentialPlusOnes?: number | null;
  };
  notes?: string;
};
type LookupMatch = { invitationId: string; guestName: string; partyName: string };
type Attendance = 'yes' | 'no';
type RsvpResponse = { guestId?: string; name: string; wedding: Attendance; welcomeEvent: Attendance };
type RsvpRecord = {
  id: string;
  invitationId: string;
  invitationName: string;
  contactEmail: string;
  contactPhone?: string;
  responses: RsvpResponse[];
  updatedAt?: unknown;
};
type InvitationEditor = {
  id: string;
  partyName: string;
  guests: InvitationGuest[];
};
type RsvpEditor = {
  id: string;
  invitationId: string;
  invitationName: string;
  contactEmail: string;
  contactPhone: string;
  responses: RsvpResponse[];
  originalEmail: string;
  originalUpdatedAt?: unknown;
};
type GuestbookRecord = GuestRecord & {
  name?: string;
  message?: string;
};

const storyPhotos: readonly RecapPhoto[] = [
  { src: mountainPhoto, caption: 'Mountain days', alt: 'Nicole and Brandt on a snowy mountain adventure.' },
  { src: skiingPhoto, caption: 'Snowfall on the slopes', alt: 'Nicole and Brandt skiing together during a snowfall.' },
  { src: snowboardPhoto, caption: 'A day on the boards', alt: 'Nicole and Brandt taking a snowy day selfie on the slopes.' },
  { src: beachPhoto, caption: 'By the water', alt: 'Nicole and Brandt together on the beach.' },
  { src: lakesidePhoto, caption: 'Lakeside together', alt: 'Nicole and Brandt overlooking a lakeside view.' },
  { src: vineyardPhoto, caption: 'A vineyard afternoon', position: 'center 22%', alt: 'Nicole and Brandt enjoying a vineyard visit together.' },
];

function firebaseMessage() {
  return firebaseEnabled
    ? null
    : 'Firebase is not configured yet. Add your VITE_FIREBASE_* values to .env.local to enable live submissions.';
}

async function save(collectionName: string, payload: Record<string, unknown>) {
  if (!db) throw new Error('Firebase is not configured.');
  await addDoc(collection(db, collectionName), { ...payload, createdAt: serverTimestamp() });
}

function normalizeName(name: string) {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function searchKeysForName(name: string) {
  const normalized = normalizeName(name);
  const tokens = normalized.split('-').filter(Boolean);
  const keys = new Set([normalized]);

  if (tokens.length >= 2) {
    const lastName = tokens[tokens.length - 1];
    keys.add(lastName);
    keys.add(`${lastName}-${tokens.slice(0, -1).join('-')}`);
  }

  return Array.from(keys).filter((key) => key.length >= 2);
}

function isSearchableGuestName(name: string) {
  return !['guest', 'wife', 'kid', '& kid'].includes(name.trim().toLowerCase());
}

function cleanGuestName(name: string) {
  return name.replace(/\s+/g, ' ').trim();
}

function lookupMatchesFromData(data: Record<string, unknown>) {
  const matches = Array.isArray(data.matches) ? data.matches : [];
  const validMatches = matches.flatMap((match) => {
    if (!match || typeof match !== 'object') return [];
    const candidate = match as Record<string, unknown>;
    if (typeof candidate.invitationId !== 'string' || typeof candidate.guestName !== 'string' || typeof candidate.partyName !== 'string') return [];
    return [{ invitationId: candidate.invitationId, guestName: candidate.guestName, partyName: candidate.partyName }];
  });
  if (validMatches.length > 0) return validMatches;
  if (typeof data.invitationId !== 'string' || typeof data.guestName !== 'string' || typeof data.partyName !== 'string') return [];
  return [{ invitationId: data.invitationId, guestName: data.guestName, partyName: data.partyName }];
}

function nextGuestId(guests: InvitationGuest[]) {
  const existingIds = new Set(guests.map((guest) => guest.id));
  let suffix = 1;
  while (existingIds.has(`guest-${suffix}`)) suffix += 1;
  return `guest-${suffix}`;
}

function hasSameTimestamp(left: unknown, right: unknown) {
  const leftMillis = left && typeof left === 'object' && 'toMillis' in left && typeof left.toMillis === 'function'
    ? left.toMillis()
    : undefined;
  const rightMillis = right && typeof right === 'object' && 'toMillis' in right && typeof right.toMillis === 'function'
    ? right.toMillis()
    : undefined;
  return leftMillis === rightMillis;
}

type FirestoreBatchAction = (batch: ReturnType<typeof writeBatch>) => void;

async function commitAdminBatch(actions: FirestoreBatchAction[]) {
  if (!db) throw new Error('Firebase is not configured.');
  if (actions.length > 450) throw new Error('This change affects too many records to save safely. Please contact support.');
  const batch = writeBatch(db);
  actions.forEach((action) => action(batch));
  await batch.commit();
}

function uniqueMatches(matches: LookupMatch[]) {
  return Array.from(new Map(matches.map((match) => [`${match.invitationId}:${match.guestName}`, match])).values());
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function authErrorMessage(error: unknown) {
  if (typeof error === 'object' && error && 'code' in error) {
    const code = String((error as { code: unknown }).code);
    if (code === 'auth/unauthorized-domain') {
      return 'This domain is not authorized in Firebase Auth. Add nicoleandbrandt.com and brandtnet1.github.io in Firebase Console > Authentication > Settings > Authorized domains.';
    }
    if (code === 'auth/operation-not-allowed') return 'Google sign-in is not enabled in Firebase.';
    if (code === 'auth/popup-closed-by-user') return 'The Google sign-in popup was closed before login completed.';
    if (code === 'auth/popup-blocked') return 'The browser blocked the Google sign-in popup.';
    return `Google sign-in failed: ${code}`;
  }
  return 'Google sign-in failed.';
}

function App() {
  return (
    <Box className="app-shell">
      <RecapNav />
      <ScrollToTop />
      <main id="main-content" className="page-main" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<RecapEntry />} />
          <Route path="/guestbook" element={<GuestbookPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <footer className="recap-footer">
        <p>With love, Nicole &amp; Brandt</p>
        <p>{wedding.date} · {wedding.city}</p>
      </footer>
    </Box>
  );
}

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const lenis = useLenis();
  useEffect(() => {
    if (hash) return;
    if (lenis) lenis.scrollTo(0, { immediate: true });
    else window.scrollTo(0, 0);
  }, [pathname, hash, lenis]);
  return null;
}

function RecapEntry() {
  const location = useLocation();
  let hasOldRsvpQuery = false;
  new URLSearchParams(location.search).forEach((_, key) => {
    if (key.toLowerCase() === 'rsvp') hasOldRsvpQuery = true;
  });
  if (hasOldRsvpQuery || /^#\/?rsvp(?:\/|$)/i.test(location.hash)) {
    return <Navigate to="/" replace />;
  }
  return <RecapHome />;
}

function RecapNav() {
  return (
    <header className="recap-nav">
      <div className="recap-nav-inner">
        <RouterLink className="recap-brand" to="/">{wedding.couple}</RouterLink>
        <nav className="recap-nav-links" aria-label="Wedding site">
          <a href="/#photos">Photos</a>
          <NavLink to="/guestbook">Guestbook</NavLink>
        </nav>
      </div>
    </header>
  );
}

function RecapHome() {
  const [active, setActive] = useState<{ gallery: readonly RecapPhoto[]; index: number } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const photo = active === null ? null : active.gallery[active.index];

  useEffect(() => {
    if (active !== null && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [active]);

  function step(delta: number) {
    setActive((selected) => selected === null ? null : {
      ...selected,
      index: (selected.index + delta + selected.gallery.length) % selected.gallery.length,
    });
  }

  function onClose() {
    setActive(null);
    opener.current?.focus({ preventScroll: true });
  }

  function gallery(photos: readonly RecapPhoto[]) {
    return (
        <div className="recap-gallery">
          {photos.map(({ src, alt, caption, position }, index) => (
            <button
              type="button" className="recap-gallery-card" key={src}
              aria-label={`Open photo: ${caption}`}
              onClick={(event) => {
                opener.current = event.currentTarget;
                setActive({ gallery: photos, index });
              }}
            >
              <img loading="lazy" decoding="async" src={src} alt={alt} style={position ? { objectPosition: position } : undefined} />
              <span>{caption}</span>
            </button>
          ))}
        </div>
    );
  }

  return (
    <div className="recap-page">
      <section className="recap-hero" aria-labelledby="recap-title">
        <div className="recap-hero-copy">
          <p className="recap-eyebrow">{wedding.date} · {wedding.city}</p>
          <h1 id="recap-title">Thank you for celebrating with us.</h1>
          <p>Whether you made the trip, raised a glass, hit the dance floor, or sent love from afar, thank you for being part of our wedding. You made it a day we’ll always remember.</p>
          <div className="recap-actions">
            <a className="recap-button" href="#photos">See the photos</a>
          </div>
        </div>
        <figure className="recap-hero-photo">
          <img src={lakesidePhoto} alt="Nicole and Brandt together on a wooden deck surrounded by trees." fetchPriority="high" />
          <figcaption>From our story, before the wedding</figcaption>
        </figure>
      </section>

      <section id="photos" className="recap-section" aria-labelledby="album-title">
        <p className="recap-eyebrow">The celebration at {wedding.venue}</p>
        <h2 id="album-title">The wedding album</h2>
        {weddingDayPhotos.length ? gallery(weddingDayPhotos) : (
          <div className="recap-album-note">
            <p>We’ll add photos from the wedding here when the album is ready to share. In the meantime, here are a few favorites from our adventures together.</p>
          </div>
        )}
      </section>

      <section className="recap-section" aria-labelledby="story-title">
        <p className="recap-eyebrow">A few favorites from our story</p>
        <h2 id="story-title">Before we said “I do”</h2>
        {gallery(storyPhotos)}
      </section>

      <section className="recap-section recap-signoff" aria-labelledby="guestbook-invite">
        <p className="recap-eyebrow">The memories we get to keep</p>
        <h2 id="guestbook-invite">What’s a moment you’ll remember?</h2>
        <p>A favorite toast, a dance-floor story, or a note from afar. We’d love to read it.</p>
        <div className="recap-actions">
          <RouterLink className="recap-button" to="/guestbook">Leave us a note</RouterLink>
        </div>
      </section>

      <dialog
        className="recap-dialog" ref={dialog} aria-labelledby="photo-dialog-title"
        onClose={onClose}
        onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            step(event.key === 'ArrowRight' ? 1 : -1);
          }
        }}
        data-lenis-prevent
      >
        <div className="recap-dialog-head">
          <h2 id="photo-dialog-title">{active?.gallery === weddingDayPhotos ? 'Wedding photos' : 'Photos from our story'}</h2>
          <button type="button" onClick={() => dialog.current?.close()}>Close</button>
        </div>
        {photo && <>
          <img src={photo.src} alt={photo.alt} />
          <div className="recap-dialog-tools">
            <button type="button" onClick={() => step(-1)}>Previous</button>
            <p aria-live="polite">{(active?.index ?? 0) + 1} of {active?.gallery.length} · {photo.caption}</p>
            <button type="button" onClick={() => step(1)}>Next</button>
          </div>
        </>}
      </dialog>
    </div>
  );
}

function Section({ title, children, tone }: { title: string; children: React.ReactNode; tone?: 'cream' | 'ember' }) {
  return (
    <Box className={`section-shell ${tone ? `section-${tone}` : ''}`} component="section" sx={{ py: { xs: 7, md: 10 } }}>
      <Container>
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-80px' }}
          transition={{ duration: 0.55, ease: [0.2, 0.9, 0.2, 1] }}
        >
          <Typography className="section-title" variant="h2" sx={{ mb: 4, fontSize: { xs: 40, md: 58 } }}>
            {title}
          </Typography>
          {children}
        </motion.div>
      </Container>
    </Box>
  );
}

function PageHeader({ title, eyebrow, children }: { title: string; eyebrow: string; children?: React.ReactNode }) {
  return (
    <Box className="page-header" sx={{ py: { xs: 7, md: 9 }, color: 'white' }}>
      <Container>
        <Stack spacing={1.5} sx={{ alignItems: 'center', maxWidth: 760, mx: 'auto', textAlign: 'center' }}>
          <Typography variant="overline" color="#e7b66d">{eyebrow}</Typography>
          <Typography variant="h1" sx={{ fontSize: { xs: 48, md: 78 }, lineHeight: 0.98 }}>{title}</Typography>
          {children}
        </Stack>
      </Container>
    </Box>
  );
}

function GuestbookPage() {
  const [status, setStatus] = useState<Status>('idle');
  const [form, setForm] = useState({ name: '', message: '' });
  const message = firebaseMessage();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setStatus('saving');
    try {
      await save('guestbook', form);
      setStatus('saved');
      setForm({ name: '', message: '' });
    } catch {
      setStatus('error');
    }
  };

  return (
    <>
      <PageHeader title="Guestbook" eyebrow="Leave a note">
        <Typography variant="h6">Share a favorite memory or leave a private note for Nicole and Brandt.</Typography>
      </PageHeader>
      <Section title="Write A Message">
        <Paper className="form-panel" component="form" onSubmit={submit} sx={{ p: { xs: 2, md: 4 }, maxWidth: 820, mx: 'auto' }}>
          <Stack spacing={2}>
            {message && <Alert severity="info">{message}</Alert>}
            {status === 'saved' && <Alert severity="success">Message posted.</Alert>}
            {status === 'error' && <Alert severity="error">Unable to submit right now.</Alert>}
            <TextField required fullWidth label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <TextField required fullWidth multiline minRows={4} label="Message" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
            <Button type="submit" variant="contained" disabled={status === 'saving'} endIcon={<FavoriteIcon />}>Post message</Button>
          </Stack>
        </Paper>
      </Section>
    </>
  );
}

function AdminPage() {
  const [user, setUser] = useState<User | null>(null);
  const [hasAdminClaim, setHasAdminClaim] = useState(false);
  const [activeCollection, setActiveCollection] = useState('rsvps');
  const [rows, setRows] = useState<GuestRecord[]>([]);
  const [error, setError] = useState('');
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('idle');
  const [inviteStatus, setInviteStatus] = useState<Status>('idle');
  const [inviteForm, setInviteForm] = useState({ partyName: '', guestNames: '' });
  const [dashboardStatus, setDashboardStatus] = useState<LoadStatus>('idle');
  const [dashboard, setDashboard] = useState({
    invited: 0,
    invitations: 0,
    respondedInvitations: 0,
    weddingAttending: 0,
    welcomeAttending: 0,
    declinedWedding: 0,
    missingInvitations: 0,
  });

  const collectionLabel = useMemo(() => ({
    rsvps: 'RSVPs',
    invitations: 'Invitations',
    guestbook: 'Guestbook',
  })[activeCollection] ?? activeCollection, [activeCollection]);

  useEffect(() => {
    if (!auth) return undefined;
    return onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setRows([]);
      setError('');
      if (!currentUser) {
        setHasAdminClaim(false);
        return;
      }
      const token = await getIdTokenResult(currentUser, true);
      setHasAdminClaim(token.claims.admin === true);
    });
  }, []);

  useEffect(() => {
    if (!db || !user || !hasAdminClaim) {
      setDashboardStatus('idle');
      return undefined;
    }

    setDashboardStatus('loading');
    let invitationDocs: GuestRecord[] | null = null;
    let rsvpDocs: RsvpRecord[] | null = null;

    const updateDashboard = () => {
      if (!invitationDocs || !rsvpDocs) return;
      const weddingAttending = rsvpDocs.flatMap((rsvp) => rsvp.responses ?? []).filter((response) => response.wedding === 'yes').length;
      const welcomeAttending = rsvpDocs.flatMap((rsvp) => rsvp.responses ?? []).filter((response) => response.welcomeEvent === 'yes').length;
      const declinedWedding = rsvpDocs.flatMap((rsvp) => rsvp.responses ?? []).filter((response) => response.wedding === 'no').length;
      setDashboard({
        invited: invitationDocs.reduce((sum, document) => sum + (((document.guests ?? []) as unknown[]).length), 0),
        invitations: invitationDocs.length,
        respondedInvitations: rsvpDocs.length,
        weddingAttending,
        welcomeAttending,
        declinedWedding,
        missingInvitations: Math.max(0, invitationDocs.length - rsvpDocs.length),
      });
      setDashboardStatus('loaded');
    };

    const unsubscribeInvitations = onSnapshot(collection(db, 'invitations'), (snapshot) => {
      invitationDocs = snapshot.docs.map((document) => ({ id: document.id, ...document.data() }));
      updateDashboard();
    }, (caught) => {
      setDashboardStatus('error');
      setError(caught.message);
    });

    const unsubscribeRsvps = onSnapshot(collection(db, 'rsvps'), (snapshot) => {
      rsvpDocs = snapshot.docs.map((document) => ({ id: document.id, ...document.data() } as RsvpRecord));
      updateDashboard();
    }, (caught) => {
      setDashboardStatus('error');
      setError(caught.message);
    });

    return () => {
      unsubscribeInvitations();
      unsubscribeRsvps();
    };
  }, [hasAdminClaim, user]);

  const load = async (collectionName: string) => {
    setActiveCollection(collectionName);
    setLoadStatus('loading');
    setError('');
    setRows([]);
    try {
      if (!db) throw new Error('Firebase is not configured.');
      const snapshot = await getDocs(query(collection(db, collectionName), orderBy('createdAt', 'desc'), limit(100)));
      setRows(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
      setLoadStatus('loaded');
    } catch (caught) {
      setLoadStatus('error');
      setError(caught instanceof Error ? caught.message : 'Unable to load records.');
    }
  };

  const login = async () => {
    if (!auth) return setError('Firebase is not configured.');
    try {
      setError('');
      await signInWithPopup(auth, googleProvider);
    } catch (caught) {
      setError(authErrorMessage(caught));
    }
  };

  const createInvitation = async (event: React.FormEvent) => {
    event.preventDefault();
    setInviteStatus('saving');
    setError('');
    try {
      if (!db) throw new Error('Firebase is not configured.');
      const firestore = db;
      const guestNames = inviteForm.guestNames
        .split('\n')
        .map((name) => name.trim())
        .filter(Boolean);
      if (guestNames.length === 0) throw new Error('Add at least one guest name.');
      const invitationRef = doc(collection(firestore, 'invitations'));
      const guests = guestNames.map((name, index) => ({ id: `${index + 1}`, name }));
      const batch = writeBatch(firestore);
      batch.set(invitationRef, {
        partyName: inviteForm.partyName || guestNames.join(', '),
        guests,
        createdAt: serverTimestamp(),
      });
      for (const name of guestNames) {
        if (!isSearchableGuestName(name)) continue;
        const normalizedName = normalizeName(name);
        const partyName = inviteForm.partyName || guestNames.join(', ');
        const match = { invitationId: invitationRef.id, guestName: name, partyName };
        const lookupRef = doc(firestore, 'inviteLookups', normalizedName);
        const existingLookup = await getDoc(lookupRef);
        const existingMatches = existingLookup.exists() && Array.isArray(existingLookup.data().matches)
          ? existingLookup.data().matches as LookupMatch[]
          : [];
        const matches = uniqueMatches([...existingMatches, match]);

        batch.set(lookupRef, {
          invitationId: matches.length === 1 ? invitationRef.id : null,
          guestName: matches.length === 1 ? name : null,
          partyName: matches.length === 1 ? partyName : null,
          matches,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        searchKeysForName(name).forEach((searchKey) => {
          batch.set(doc(firestore, 'inviteNameSearch', `${searchKey}__${invitationRef.id}__${normalizedName}`), {
            invitationId: invitationRef.id,
            guestName: name,
            partyName,
            searchKey,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
      }
      await batch.commit();
      setInviteForm({ partyName: '', guestNames: '' });
      setInviteStatus('saved');
    } catch (caught) {
      setInviteStatus('error');
      setError(caught instanceof Error ? caught.message : 'Unable to create invitation.');
    }
  };

  const saveInvitation = async (draft: InvitationEditor) => {
    if (!db) throw new Error('Firebase is not configured.');
    const firestore = db;
    const guests = draft.guests
      .map((guest) => ({ ...guest, name: cleanGuestName(guest.name) }))
      .filter((guest) => Boolean(guest.name));
    if (guests.length === 0) throw new Error('Add at least one guest name.');
    if (new Set(guests.map((guest) => guest.id)).size !== guests.length) throw new Error('Each guest needs a unique invitation slot.');

    const partyName = cleanGuestName(draft.partyName) || guests.map((guest) => guest.name).join(', ');
    const [lookupSnapshot, nameSearchSnapshot] = await Promise.all([
      getDocs(collection(firestore, 'inviteLookups')),
      getDocs(query(collection(firestore, 'inviteNameSearch'), where('invitationId', '==', draft.id))),
    ]);
    const lookupDocuments = new Map(lookupSnapshot.docs.map((document) => [document.id, document]));
    const lookupMatchesByName = new Map(lookupSnapshot.docs.map((document) => [
      document.id,
      lookupMatchesFromData(document.data() as Record<string, unknown>),
    ]));
    const nextMatchesByName = new Map<string, LookupMatch[]>();

    lookupMatchesByName.forEach((matches, normalizedName) => {
      if (!matches.some((match) => match.invitationId === draft.id)) return;
      nextMatchesByName.set(normalizedName, matches.filter((match) => match.invitationId !== draft.id));
    });
    guests.forEach((guest) => {
      if (!isSearchableGuestName(guest.name)) return;
      const normalizedName = normalizeName(guest.name);
      if (!normalizedName) return;
      nextMatchesByName.set(normalizedName, [
        ...(nextMatchesByName.get(normalizedName) ?? lookupMatchesByName.get(normalizedName) ?? []),
        { invitationId: draft.id, guestName: guest.name, partyName },
      ]);
    });

    const nextNameSearch = new Map<string, LookupMatch & { searchKey: string }>();
    guests.forEach((guest) => {
      if (!isSearchableGuestName(guest.name)) return;
      const normalizedName = normalizeName(guest.name);
      if (!normalizedName) return;
      searchKeysForName(guest.name).forEach((searchKey) => {
        nextNameSearch.set(`${searchKey}__${draft.id}__${normalizedName}`, {
          invitationId: draft.id,
          guestName: guest.name,
          partyName,
          searchKey,
        });
      });
    });

    const existingNameSearch = new Map(nameSearchSnapshot.docs.map((document) => [document.id, document]));
    const actions: FirestoreBatchAction[] = [
      (batch) => batch.update(doc(firestore, 'invitations', draft.id), { partyName, guests, updatedAt: serverTimestamp() }),
    ];

    nextMatchesByName.forEach((matches, normalizedName) => {
      const nextMatches = uniqueMatches(matches).sort((left, right) => (
        left.invitationId.localeCompare(right.invitationId) || left.guestName.localeCompare(right.guestName)
      ));
      const existing = lookupDocuments.get(normalizedName);
      const lookupRef = doc(firestore, 'inviteLookups', normalizedName);
      if (nextMatches.length === 0) {
        if (existing) actions.push((batch) => batch.delete(lookupRef));
        return;
      }
      const [onlyMatch] = nextMatches;
      const payload = {
        invitationId: nextMatches.length === 1 ? onlyMatch.invitationId : null,
        guestName: nextMatches.length === 1 ? onlyMatch.guestName : null,
        partyName: nextMatches.length === 1 ? onlyMatch.partyName : null,
        matches: nextMatches,
        updatedAt: serverTimestamp(),
      };
      if (existing) {
        actions.push((batch) => batch.set(lookupRef, payload, { merge: true }));
      } else {
        actions.push((batch) => batch.set(lookupRef, { ...payload, createdAt: serverTimestamp() }));
      }
    });

    existingNameSearch.forEach((document, id) => {
      if (!nextNameSearch.has(id)) actions.push((batch) => batch.delete(document.ref));
    });
    nextNameSearch.forEach((record, id) => {
      const existing = existingNameSearch.get(id);
      const nameSearchRef = doc(firestore, 'inviteNameSearch', id);
      if (existing) {
        actions.push((batch) => batch.set(nameSearchRef, { ...record, updatedAt: serverTimestamp() }, { merge: true }));
      } else {
        actions.push((batch) => batch.set(nameSearchRef, { ...record, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
      }
    });

    await commitAdminBatch(actions);

  };

  const deleteInvitation = async (invitationId: string) => {
    if (!db) throw new Error('Firebase is not configured.');
    const firestore = db;
    const [lookupSnapshot, nameSearchSnapshot, emailLookupSnapshot] = await Promise.all([
      getDocs(collection(firestore, 'inviteLookups')),
      getDocs(query(collection(firestore, 'inviteNameSearch'), where('invitationId', '==', invitationId))),
      getDocs(query(collection(firestore, 'rsvpEmailLookups'), where('invitationId', '==', invitationId))),
    ]);
    const actions: FirestoreBatchAction[] = [
      (batch) => batch.delete(doc(firestore, 'invitations', invitationId)),
      (batch) => batch.delete(doc(firestore, 'rsvps', invitationId)),
      ...nameSearchSnapshot.docs.map((document) => (batch: ReturnType<typeof writeBatch>) => batch.delete(document.ref)),
      ...emailLookupSnapshot.docs.map((document) => (batch: ReturnType<typeof writeBatch>) => batch.delete(document.ref)),
    ];

    lookupSnapshot.docs.forEach((document) => {
      const currentMatches = lookupMatchesFromData(document.data() as Record<string, unknown>);
      const nextMatches = currentMatches.filter((match) => match.invitationId !== invitationId);
      if (nextMatches.length === currentMatches.length) return;
      if (nextMatches.length === 0) {
        actions.push((batch) => batch.delete(document.ref));
        return;
      }
      const [onlyMatch] = nextMatches;
      actions.push((batch) => batch.set(document.ref, {
        invitationId: nextMatches.length === 1 ? onlyMatch.invitationId : null,
        guestName: nextMatches.length === 1 ? onlyMatch.guestName : null,
        partyName: nextMatches.length === 1 ? onlyMatch.partyName : null,
        matches: nextMatches,
        updatedAt: serverTimestamp(),
      }, { merge: true }));
    });

    await commitAdminBatch(actions);

    const [freshLookupSnapshot, freshNameSearchSnapshot, freshEmailLookupSnapshot] = await Promise.all([
      getDocs(collection(firestore, 'inviteLookups')),
      getDocs(query(collection(firestore, 'inviteNameSearch'), where('invitationId', '==', invitationId))),
      getDocs(query(collection(firestore, 'rsvpEmailLookups'), where('invitationId', '==', invitationId))),
    ]);
    const cleanupActions: FirestoreBatchAction[] = [
      ...freshNameSearchSnapshot.docs.map((document) => (batch: ReturnType<typeof writeBatch>) => batch.delete(document.ref)),
      ...freshEmailLookupSnapshot.docs.map((document) => (batch: ReturnType<typeof writeBatch>) => batch.delete(document.ref)),
    ];
    freshLookupSnapshot.docs.forEach((document) => {
      const currentMatches = lookupMatchesFromData(document.data() as Record<string, unknown>);
      const nextMatches = currentMatches.filter((match) => match.invitationId !== invitationId);
      if (nextMatches.length === currentMatches.length) return;
      if (nextMatches.length === 0) {
        cleanupActions.push((batch) => batch.delete(document.ref));
        return;
      }
      const [onlyMatch] = nextMatches;
      cleanupActions.push((batch) => batch.set(document.ref, {
        invitationId: nextMatches.length === 1 ? onlyMatch.invitationId : null,
        guestName: nextMatches.length === 1 ? onlyMatch.guestName : null,
        partyName: nextMatches.length === 1 ? onlyMatch.partyName : null,
        matches: nextMatches,
        updatedAt: serverTimestamp(),
      }, { merge: true }));
    });
    await commitAdminBatch(cleanupActions);
  };

  const saveRsvp = async (draft: RsvpEditor) => {
    if (!db) throw new Error('Firebase is not configured.');
    const firestore = db;
    const contactEmail = normalizeEmail(draft.contactEmail);
    if (!contactEmail) throw new Error('A confirmation email is required.');
    const responses = draft.responses.map((response) => {
      const name = cleanGuestName(response.name);
      if (!name) throw new Error('Each RSVP response needs a guest name.');
      return { ...response, name };
    });
    if (responses.length === 0) throw new Error('Add at least one RSVP response.');

    const rsvpRef = doc(firestore, 'rsvps', draft.id);
    const emailLookupRef = doc(firestore, 'rsvpEmailLookups', contactEmail);
    const originalEmail = normalizeEmail(draft.originalEmail);
    const originalEmailLookupRef = doc(firestore, 'rsvpEmailLookups', originalEmail);
    await runTransaction(firestore, async (transaction) => {
      const [currentRsvp, currentEmailLookup, originalEmailLookup] = await Promise.all([
        transaction.get(rsvpRef),
        transaction.get(emailLookupRef),
        transaction.get(originalEmailLookupRef),
      ]);
      if (!currentRsvp.exists()) throw new Error('This RSVP was deleted. Reload the list before making changes.');
      const currentData = currentRsvp.data();
      if (normalizeEmail(String(currentData.contactEmail ?? '')) !== originalEmail || !hasSameTimestamp(draft.originalUpdatedAt, currentData.updatedAt)) {
        throw new Error('This RSVP changed in another window. Reload the list before making changes.');
      }
      if (currentEmailLookup.exists() && String(currentEmailLookup.data().invitationId ?? '') !== draft.id) {
        throw new Error('That email address is already linked to another RSVP.');
      }
      transaction.set(rsvpRef, {
        invitationId: draft.id,
        invitationName: cleanGuestName(draft.invitationName) || draft.id,
        contactEmail,
        contactPhone: cleanGuestName(draft.contactPhone),
        responses,
        createdAt: currentData.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (originalEmail !== contactEmail && originalEmailLookup.exists() && String(originalEmailLookup.data().invitationId ?? '') === draft.id) {
        transaction.delete(originalEmailLookupRef);
      }
      transaction.set(emailLookupRef, {
        invitationId: draft.id,
        contactEmail,
        updatedAt: serverTimestamp(),
      });
    });
  };

  const deleteRsvp = async (rsvpId: string) => {
    if (!db) throw new Error('Firebase is not configured.');
    const firestore = db;
    const emailLookupSnapshot = await getDocs(query(
      collection(firestore, 'rsvpEmailLookups'),
      where('invitationId', '==', rsvpId),
    ));
    await commitAdminBatch([
      (batch) => batch.delete(doc(firestore, 'rsvps', rsvpId)),
      ...emailLookupSnapshot.docs.map((document) => (batch: ReturnType<typeof writeBatch>) => batch.delete(document.ref)),
    ]);
  };

  return (
    <>
      <PageHeader title="Admin" eyebrow="Private dashboard">
                <Typography variant="h6">Review RSVPs, invitations, and guestbook submissions.</Typography>
      </PageHeader>
      <Section title="Submissions">
        <Paper className="form-panel" sx={{ p: { xs: 2, md: 4 }, maxWidth: 1120, mx: 'auto' }}>
          <Stack spacing={2.5}>
            {firebaseMessage() && <Alert severity="info">{firebaseMessage()}</Alert>}
            {error && <Alert severity="error">{error}</Alert>}
            {!user ? (
              <Button variant="contained" startIcon={<LoginIcon />} onClick={login}>Sign in with Google</Button>
            ) : (
              <>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
                  <Chip label={user.email} />
                  <Chip color={hasAdminClaim ? 'success' : 'warning'} label={hasAdminClaim ? 'Admin claim active' : 'Admin claim missing'} />
                  <Button startIcon={<LogoutIcon />} onClick={() => auth && signOut(auth)}>Sign out</Button>
                </Stack>
                {!hasAdminClaim ? (
                  <Alert severity="warning">
                    This account can sign in, but Firestore reads require the private Firebase Auth custom claim `admin: true`.
                    Run `npm run set-admins`, then sign out and back in.
                  </Alert>
                ) : (
                  <>
                    <Paper variant="outlined" sx={{ p: 2.5 }}>
                      <Stack spacing={2}>
                        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ justifyContent: 'space-between' }}>
                          <Typography variant="h5">Dashboard</Typography>
                          <Chip color={dashboardStatus === 'error' ? 'error' : dashboardStatus === 'loaded' ? 'success' : 'default'} label={dashboardStatus === 'loaded' ? 'Live' : dashboardStatus === 'loading' ? 'Syncing' : 'Waiting'} />
                        </Stack>
                        <Grid container spacing={2}>
                          {[
                            ['Invited guests', dashboard.invited],
                            ['Invitation groups', dashboard.invitations],
                            ['Responded groups', dashboard.respondedInvitations],
                            ['Missing RSVPs', dashboard.missingInvitations],
                            ['Wedding attending', dashboard.weddingAttending],
                            ['Welcome attending', dashboard.welcomeAttending],
                            ['Wedding declined', dashboard.declinedWedding],
                          ].map(([label, value]) => (
                            <Grid key={label} size={{ xs: 12, sm: 6, md: 3 }}>
                              <Paper className="lift-card" sx={{ p: 2 }}>
                                <Typography variant="overline">{label}</Typography>
                                <Typography variant="h4">{value}</Typography>
                              </Paper>
                            </Grid>
                          ))}
                        </Grid>
                      </Stack>
                    </Paper>
                    <Paper component="form" variant="outlined" onSubmit={createInvitation} sx={{ p: 2.5 }}>
                      <Stack spacing={2}>
                        <Typography variant="h5">Create invitation group</Typography>
                        {inviteStatus === 'saved' && <Alert severity="success">Invitation group created.</Alert>}
                        {inviteStatus === 'error' && <Alert severity="error">Unable to create invitation group.</Alert>}
                        <TextField
                          fullWidth
                          label="Invitation name"
                          value={inviteForm.partyName}
                          onChange={(event) => setInviteForm({ ...inviteForm, partyName: event.target.value })}
                          helperText="Example: Smith Family or Jeff Smith"
                        />
                        <TextField
                          required
                          fullWidth
                          multiline
                          minRows={4}
                          label="Invited guests"
                          value={inviteForm.guestNames}
                          onChange={(event) => setInviteForm({ ...inviteForm, guestNames: event.target.value })}
                          helperText="One full guest name per line. Example: Jeff Smith, Maddie Smith, Anne Smith."
                        />
                        <Button type="submit" variant="contained" disabled={inviteStatus === 'saving'}>
                          {inviteStatus === 'saving' ? 'Creating' : 'Create invitation'}
                        </Button>
                      </Stack>
                    </Paper>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                      <Button variant={activeCollection === 'rsvps' ? 'contained' : 'outlined'} onClick={() => load('rsvps')}>Load RSVPs</Button>
                      <Button variant={activeCollection === 'invitations' ? 'contained' : 'outlined'} onClick={() => load('invitations')}>Load invitations</Button>
                      <Button variant={activeCollection === 'guestbook' ? 'contained' : 'outlined'} onClick={() => load('guestbook')}>Load guestbook</Button>
                    </Stack>
                    {loadStatus === 'loading' && <Alert severity="info">Loading {collectionLabel}...</Alert>}
                    {loadStatus === 'loaded' && rows.length === 0 && <Alert severity="info">No {collectionLabel} records found.</Alert>}
                    {rows.length > 0 && activeCollection === 'invitations' && (
                      <InvitationAdminTable
                        rows={rows as InvitationAdminRecord[]}
                        onSave={saveInvitation}
                        onDelete={deleteInvitation}
                        onChanged={() => { void load('invitations'); }}
                      />
                    )}
                    {rows.length > 0 && activeCollection === 'rsvps' && (
                      <RsvpAdminTable
                        rows={rows as RsvpRecord[]}
                        onSave={saveRsvp}
                        onDelete={deleteRsvp}
                        onChanged={() => { void load('rsvps'); }}
                      />
                    )}
                    {rows.length > 0 && activeCollection === 'guestbook' && <GuestbookAdminTable rows={rows as GuestbookRecord[]} />}
                  </>
                )}
              </>
            )}
          </Stack>
        </Paper>
      </Section>
    </>
  );
}

function RsvpAdminTable({
  rows,
  onSave,
  onDelete,
  onChanged,
}: {
  rows: RsvpRecord[];
  onSave: (draft: RsvpEditor) => Promise<void>;
  onDelete: (rsvpId: string) => Promise<void>;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<RsvpEditor | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState('');

  const responseLabel = (response: RsvpResponse) => {
    const wedding = response.wedding === 'yes' ? 'Wedding yes' : 'Wedding no';
    const welcome = response.welcomeEvent === 'yes' ? 'Welcome yes' : 'Welcome no';
    return `${response.name} - ${wedding} / ${welcome}`;
  };

  const startEditing = (row: RsvpRecord) => {
    setEditing({
      id: row.id,
      invitationId: row.invitationId || row.id,
      invitationName: row.invitationName || row.id,
      contactEmail: row.contactEmail ?? '',
      contactPhone: row.contactPhone ?? '',
      responses: (row.responses ?? []).map((response) => ({ ...response })),
      originalEmail: row.contactEmail ?? '',
      originalUpdatedAt: row.updatedAt,
    });
    setStatus('idle');
    setError('');
  };

  const updateResponse = (index: number, update: Partial<RsvpResponse>) => {
    setEditing((current) => current && {
      ...current,
      responses: current.responses.map((response, responseIndex) => (
        responseIndex === index ? { ...response, ...update } : response
      )),
    });
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setStatus('saving');
    setError('');
    try {
      await onSave(editing);
      setEditing(null);
      setStatus('saved');
      onChanged();
    } catch (caught) {
      setStatus('error');
      setError(caught instanceof Error ? caught.message : 'Unable to save this RSVP.');
    }
  };

  const remove = async () => {
    if (!editing || !window.confirm('Delete this RSVP? The invitation will remain, and the guest can submit a new RSVP.')) return;
    setStatus('saving');
    setError('');
    try {
      await onDelete(editing.id);
      setEditing(null);
      setStatus('saved');
      onChanged();
    } catch (caught) {
      setStatus('error');
      setError(caught instanceof Error ? caught.message : 'Unable to delete this RSVP.');
    }
  };

  return (
    <Stack spacing={2}>
      {status === 'saved' && <Alert severity="success">RSVP updated.</Alert>}
      {status === 'error' && <Alert severity="error">{error}</Alert>}
      {editing && (
        <Paper component="form" variant="outlined" onSubmit={save} sx={{ p: 2.5 }}>
          <Stack spacing={2}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}>
              <Box>
                <Typography variant="h6">Edit RSVP</Typography>
                <Typography variant="body2" color="text.secondary">{editing.invitationName}</Typography>
              </Box>
              <Button type="button" variant="text" onClick={() => setEditing(null)}>Cancel</Button>
            </Stack>
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, md: 6 }}>
                <TextField
                  required
                  fullWidth
                  type="email"
                  label="Confirmation email"
                  value={editing.contactEmail}
                  onChange={(event) => setEditing({ ...editing, contactEmail: event.target.value })}
                />
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <TextField
                  fullWidth
                  label="Phone"
                  value={editing.contactPhone}
                  onChange={(event) => setEditing({ ...editing, contactPhone: event.target.value })}
                />
              </Grid>
            </Grid>
            <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>Guest responses</Typography>
            {editing.responses.map((response, index) => (
              <Paper key={`${response.guestId ?? response.name}-${index}`} variant="outlined" sx={{ p: 2 }}>
                <Stack spacing={1.5}>
                  <TextField
                    required
                    fullWidth
                    label="Guest name"
                    value={response.name}
                    onChange={(event) => updateResponse(index, { name: event.target.value })}
                  />
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                    <ToggleButtonGroup
                      exclusive
                      color="primary"
                      value={response.wedding}
                      onChange={(_, value: Attendance | null) => value && updateResponse(index, { wedding: value })}
                      aria-label={`${response.name} wedding RSVP`}
                    >
                      <ToggleButton value="yes">Wedding: attending</ToggleButton>
                      <ToggleButton value="no">Wedding: not attending</ToggleButton>
                    </ToggleButtonGroup>
                    <ToggleButtonGroup
                      exclusive
                      color="primary"
                      value={response.welcomeEvent}
                      onChange={(_, value: Attendance | null) => value && updateResponse(index, { welcomeEvent: value })}
                      aria-label={`${response.name} welcome event RSVP`}
                    >
                      <ToggleButton value="yes">Welcome: attending</ToggleButton>
                      <ToggleButton value="no">Welcome: not attending</ToggleButton>
                    </ToggleButtonGroup>
                  </Stack>
                </Stack>
              </Paper>
            ))}
            <Alert severity="info">Saving sends an updated RSVP confirmation to this email address.</Alert>
            <Stack direction={{ xs: 'column-reverse', sm: 'row' }} spacing={1} sx={{ justifyContent: 'space-between' }}>
              <Button type="button" color="error" onClick={() => { void remove(); }} disabled={status === 'saving'}>Delete RSVP</Button>
              <Button type="submit" variant="contained" disabled={status === 'saving'}>{status === 'saving' ? 'Saving' : 'Save RSVP'}</Button>
            </Stack>
          </Stack>
        </Paper>
      )}
      <TableContainer component={Paper} variant="outlined" sx={{ maxHeight: 620 }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell>Invitation</TableCell>
              <TableCell>Contact</TableCell>
              <TableCell>Responses</TableCell>
              <TableCell>Totals</TableCell>
              <TableCell>Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => {
              const weddingYes = (row.responses ?? []).filter((response) => response.wedding === 'yes').length;
              const welcomeYes = (row.responses ?? []).filter((response) => response.welcomeEvent === 'yes').length;

              return (
                <TableRow key={row.id} hover sx={{ verticalAlign: 'top' }}>
                  <TableCell sx={{ minWidth: 200 }}>
                    <Stack spacing={0.5}>
                      <Typography sx={{ fontWeight: 800 }}>{row.invitationName || row.id}</Typography>
                      <Typography variant="caption" color="text.secondary">{row.invitationId || row.id}</Typography>
                    </Stack>
                  </TableCell>
                  <TableCell sx={{ minWidth: 220 }}>
                    <Stack spacing={0.5}>
                      <Typography>{row.contactEmail}</Typography>
                      {row.contactPhone && <Typography color="text.secondary">{row.contactPhone}</Typography>}
                    </Stack>
                  </TableCell>
                  <TableCell sx={{ minWidth: 360 }}>
                    <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
                      {(row.responses ?? []).map((response, index) => (
                        <Chip
                          key={`${row.id}-${response.guestId ?? response.name}-${index}`}
                          label={responseLabel(response)}
                          size="small"
                          color={response.wedding === 'yes' ? 'success' : 'default'}
                          variant={response.welcomeEvent === 'yes' ? 'filled' : 'outlined'}
                        />
                      ))}
                    </Stack>
                  </TableCell>
                  <TableCell sx={{ minWidth: 150 }}>
                    <Stack spacing={0.5}>
                      <Typography variant="caption">Wedding: {weddingYes}/{row.responses?.length ?? 0}</Typography>
                      <Typography variant="caption">Welcome: {welcomeYes}/{row.responses?.length ?? 0}</Typography>
                    </Stack>
                  </TableCell>
                  <TableCell><Button size="small" onClick={() => startEditing(row)}>Edit</Button></TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
    </Stack>
  );
}

function GuestbookAdminTable({ rows }: { rows: GuestbookRecord[] }) {
  return (
    <TableContainer component={Paper} variant="outlined" sx={{ maxHeight: 620 }}>
      <Table size="small" stickyHeader>
        <TableHead>
          <TableRow>
            <TableCell>Name</TableCell>
            <TableCell>Message</TableCell>
            <TableCell>Record</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id} hover sx={{ verticalAlign: 'top' }}>
              <TableCell sx={{ minWidth: 180 }}>
                <Typography sx={{ fontWeight: 800 }}>{row.name}</Typography>
              </TableCell>
              <TableCell sx={{ minWidth: 420 }}>
                <Typography sx={{ whiteSpace: 'pre-wrap' }}>{row.message}</Typography>
              </TableCell>
              <TableCell sx={{ minWidth: 180 }}>
                <Typography variant="caption" color="text.secondary">{row.id}</Typography>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function InvitationAdminTable({
  rows,
  onSave,
  onDelete,
  onChanged,
}: {
  rows: InvitationAdminRecord[];
  onSave: (draft: InvitationEditor) => Promise<void>;
  onDelete: (invitationId: string) => Promise<void>;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<InvitationEditor | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState('');

  const startEditing = (row: InvitationAdminRecord) => {
    setEditing({
      id: row.id,
      partyName: row.partyName ?? row.envelopeName ?? '',
      guests: (row.guests ?? []).map((guest) => ({ ...guest })),
    });
    setStatus('idle');
    setError('');
  };

  const updateGuest = (id: string, name: string) => {
    setEditing((current) => current && {
      ...current,
      guests: current.guests.map((guest) => (guest.id === id ? { ...guest, name } : guest)),
    });
  };

  const addGuest = () => {
    setEditing((current) => current && {
      ...current,
      guests: [...current.guests, { id: nextGuestId(current.guests), name: '' }],
    });
  };

  const removeGuest = (id: string) => {
    setEditing((current) => current && {
      ...current,
      guests: current.guests.filter((guest) => guest.id !== id),
    });
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setStatus('saving');
    setError('');
    try {
      await onSave(editing);
      setEditing(null);
      setStatus('saved');
      onChanged();
    } catch (caught) {
      setStatus('error');
      setError(caught instanceof Error ? caught.message : 'Unable to save this invitation.');
    }
  };

  const remove = async () => {
    if (!editing || !window.confirm('Delete this invitation and its RSVP? This cannot be undone.')) return;
    setStatus('saving');
    setError('');
    try {
      await onDelete(editing.id);
      setEditing(null);
      setStatus('saved');
      onChanged();
    } catch (caught) {
      setStatus('error');
      setError(caught instanceof Error ? caught.message : 'Unable to delete this invitation.');
    }
  };

  return (
    <Stack spacing={2}>
      {status === 'saved' && <Alert severity="success">Invitation and name search updated.</Alert>}
      {status === 'error' && <Alert severity="error">{error}</Alert>}
      {editing && (
        <Paper component="form" variant="outlined" onSubmit={save} sx={{ p: 2.5 }}>
          <Stack spacing={2}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}>
              <Typography variant="h6">Edit invitation</Typography>
              <Button type="button" variant="text" onClick={() => setEditing(null)}>Cancel</Button>
            </Stack>
            <TextField
              fullWidth
              label="Invitation name"
              value={editing.partyName}
              onChange={(event) => setEditing({ ...editing, partyName: event.target.value })}
              helperText="Leave blank to use the invited guests' names."
            />
            <Stack spacing={1.5}>
              <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>Invited guests</Typography>
              {editing.guests.map((guest, index) => (
                <Stack key={guest.id} direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
                  <TextField
                    required
                    fullWidth
                    label={`Guest ${index + 1}`}
                    value={guest.name}
                    onChange={(event) => updateGuest(guest.id, event.target.value)}
                  />
                  <Button
                    type="button"
                    color="error"
                    onClick={() => removeGuest(guest.id)}
                    disabled={editing.guests.length === 1}
                  >
                    Remove
                  </Button>
                </Stack>
              ))}
              <Button type="button" variant="outlined" onClick={addGuest} sx={{ alignSelf: 'flex-start' }}>Add person</Button>
            </Stack>
            <Alert severity="info">Saving immediately updates first- and last-name invitation search for this household.</Alert>
            <Stack direction={{ xs: 'column-reverse', sm: 'row' }} spacing={1} sx={{ justifyContent: 'space-between' }}>
              <Button type="button" color="error" onClick={() => { void remove(); }} disabled={status === 'saving'}>Delete invitation</Button>
              <Button type="submit" variant="contained" disabled={status === 'saving'}>{status === 'saving' ? 'Saving' : 'Save invitation'}</Button>
            </Stack>
          </Stack>
        </Paper>
      )}
      <TableContainer component={Paper} variant="outlined" sx={{ maxHeight: 620 }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell>Invitation</TableCell>
              <TableCell>Guests</TableCell>
              <TableCell>Counts</TableCell>
              <TableCell>Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id} hover sx={{ verticalAlign: 'top' }}>
                <TableCell sx={{ minWidth: 190 }}>
                  <Stack spacing={0.5}>
                    <Typography sx={{ fontWeight: 800 }}>{row.partyName || row.envelopeName || row.id}</Typography>
                    {row.envelopeName && row.envelopeName !== row.partyName && (
                      <Typography variant="caption" color="text.secondary">{row.envelopeName}</Typography>
                    )}
                    <Typography variant="caption" color="text.secondary">{row.id}</Typography>
                  </Stack>
                </TableCell>
                <TableCell sx={{ minWidth: 260 }}>
                  <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
                    {(row.guests ?? []).map((guest) => (
                      <Chip key={`${row.id}-${guest.id}`} label={guest.name} size="small" />
                    ))}
                  </Stack>
                </TableCell>
                <TableCell sx={{ minWidth: 150 }}>
                  <Stack spacing={0.5}>
                    <Typography variant="caption">Guests: {row.guests?.length ?? 0}</Typography>
                    <Typography variant="caption">Kids: {row.counts?.kids ?? '-'}</Typography>
                    <Typography variant="caption">Plus ones: {row.counts?.potentialPlusOnes ?? '-'}</Typography>
                  </Stack>
                </TableCell>
                <TableCell><Button size="small" onClick={() => startEditing(row)}>Edit</Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Stack>
  );
}

export default App;
