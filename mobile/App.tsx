import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as ImagePicker from 'expo-image-picker';
import { getLocales } from 'expo-localization';
import { recognizeText, hasNativeReader } from './modules/kinfold-ai';
import { deviceStatus, readInCloud, readPrivately, toSpanish, DeviceTimeout, type Reading } from './src/ai';
import { STRINGS, type Lang } from './src/strings';
// @ts-ignore: shared plain-JS file
import { SAMPLES } from './src/samples';

const NAVY = '#071C45';
const GOLD = '#D7B06A';
const INK = '#1F2A44';
const LINE = '#E3E6EE';

type Busy = null | 'scan' | 'device' | 'cloud';

export default function App() {
  const [lang, setLang] = useState<Lang>(getLocales()[0]?.languageCode === 'es' ? 'es' : 'en');
  const t = STRINGS[lang];
  const [status, setStatus] = useState(deviceStatus());
  const [text, setText] = useState('');
  const [reading, setReading] = useState<Reading | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState<Record<number, string>>({});
  const [finishing, setFinishing] = useState(false); // a timed-out private read still running on the phone
  const finishId = useRef(0);

  useEffect(() => { setStatus(deviceStatus()); }, []);

  const statusText =
    status === 'available' ? t.statusDevice
      : status === 'notEnabled' ? t.statusNotEnabled
        : status === 'notReady' ? t.statusNotReady : t.statusNone;

  function reset(newText: string) { setText(newText); setReading(null); setError(''); setConsent(false); setConfirmed({}); }

  async function pick(camera: boolean) {
    if (!hasNativeReader) { setError(t.errNative); return; }
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const res = camera
      ? await ImagePicker.launchCameraAsync({ quality: 1 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (res.canceled || !res.assets?.[0]) return;
    reset('');
    setBusy('scan');
    try {
      const found = await recognizeText(res.assets[0].uri);
      if (!found.trim()) setError(t.errPhoto); else setText(found);
    } catch { setError(t.errPhoto); } finally { setBusy(null); }
  }

  async function run(where: 'device' | 'cloud') {
    setError(''); setReading(null); setConsent(false); setConfirmed({});
    if (where === 'device' && finishing) return;
    if (where === 'device' && status !== 'available') { setConsent(true); return; } // never send without a tap
    setBusy(where);
    try {
      let r = where === 'device' ? await readPrivately(text) : await readInCloud(text);
      if (r.ok && lang === 'es') r = await toSpanish(r);
      if (!r.ok) setError(t.errRead); else setReading(r);
    } catch (e) {
      if (e instanceof DeviceTimeout) {
        setError(t.errTimeout); setFinishing(true);
        const id = ++finishId.current; // only the newest timed-out read may re-enable Read
        const done = () => { if (finishId.current === id) setFinishing(false); };
        e.pending.then(done, done); setTimeout(done, 300000);
      } else setError(t.errRead);
    } finally { setBusy(null); }
  }

  return (
    <SafeAreaView style={s.safe}>
      <StatusBar style="light" />
      <View style={s.header}>
        <Text style={s.brand} accessibilityRole="header">Kinfold</Text>
        <Pressable onPress={() => setLang(lang === 'en' ? 'es' : 'en')} accessibilityLabel={t.langLabel} style={s.langBtn}>
          <Text style={s.langText}>{t.lang}</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={s.body}>
        <Text style={s.tagline}>{t.tagline}</Text>
        <View style={s.pill}><Text style={s.pillText}>{statusText}</Text></View>

        <Text style={s.label}>{t.photo}</Text>
        <View style={s.row}>
          <Btn label={t.camera} onPress={() => pick(true)} gold />
          <Btn label={t.library} onPress={() => pick(false)} />
        </View>

        <Text style={s.label}>{t.samples}</Text>
        <View style={s.wrap}>
          {SAMPLES.map((x: any) => (
            <Pressable key={x.id} onPress={() => reset(x.text)} style={s.chip} accessibilityRole="button">
              <Text style={s.chipText}>{x.label[lang]}</Text>
            </Pressable>
          ))}
        </View>

        {busy === 'scan' && <Spinner label={t.scanning} />}

        {!!text && (
          <View style={s.card}>
            <Text style={s.cardTitle}>{t.textTitle}</Text>
            <Text style={s.preview} numberOfLines={8}>{text}</Text>
            <Btn label={t.read} onPress={() => run('device')} gold disabled={!!busy || finishing} />
            {finishing && <Text style={s.p}>{t.finishing}</Text>}
          </View>
        )}

        {consent && (
          <View style={[s.card, s.consent]} accessibilityViewIsModal>
            <Text style={s.cardTitle}>{t.consentTitle}</Text>
            <Text style={s.p}>{t.consentBody}</Text>
            <View style={s.row}>
              <Btn label={t.consentYes} onPress={() => run('cloud')} gold />
              <Btn label={t.consentNo} onPress={() => setConsent(false)} />
            </View>
          </View>
        )}

        {(busy === 'device' || busy === 'cloud') && <Spinner label={busy === 'cloud' ? t.readingCloud : t.reading} />}
        {!!error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}

        {reading && (
          <View style={s.card}>
            <Text style={s.source}>
              {(reading.source === 'on_device' ? t.sourceDevice : t.sourceCloud) + ` · ${((reading.ms ?? 0) / 1000).toFixed(1)}s`}
            </Text>
            <Text style={s.p}>{reading.summary}</Text>
            <Text style={s.cardTitle}>{t.actions}</Text>
            {reading.actions.length === 0 && <Text style={s.p}>{t.noActions}</Text>}
            {reading.actions.map((a, i) => (
              <View key={i} style={s.action}>
                <Text style={s.actionTitle}>{a.title}</Text>
                {confirmed[i] && <Text style={s.ok}>{confirmed[i]} · {t.confirmed}</Text>}
                {!confirmed[i] && a.suggested && (
                  <View>
                    <Text style={s.p}>{t.suggested(a.suggested)}</Text>
                    <Btn label={t.useDate(a.suggested)} onPress={() => setConfirmed((c) => ({ ...c, [i]: a.suggested as string }))} />
                  </View>
                )}
                {a.dateCheck === 'removed' && <Text style={s.warn}>{t.removed}</Text>}
              </View>
            ))}
            {reading.questions.length > 0 && <Text style={s.cardTitle}>{t.questions}</Text>}
            {reading.questions.map((q, i) => <Text key={i} style={s.p}>• {q}</Text>)}
          </View>
        )}

        <Text style={s.fine}>{t.disclaimer}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Btn({ label, onPress, gold, disabled }: { label: string; onPress: () => void; gold?: boolean; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button"
      style={({ pressed }) => [s.btn, gold ? s.btnGold : s.btnGhost, (pressed || disabled) && { opacity: 0.6 }]}>
      <Text style={[s.btnText, { color: gold ? NAVY : '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

function Spinner({ label }: { label: string }) {
  return (
    <View style={s.spin} accessibilityLiveRegion="polite">
      <ActivityIndicator color={GOLD} />
      <Text style={s.spinText}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: NAVY },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12 },
  brand: { color: '#fff', fontSize: 26, fontWeight: '800' },
  langBtn: { borderColor: GOLD, borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6, minHeight: 44, justifyContent: 'center' },
  langText: { color: GOLD, fontWeight: '700' },
  body: { padding: 20, gap: 14, paddingBottom: 48 },
  tagline: { color: '#fff', fontSize: 20, fontWeight: '700', lineHeight: 26 },
  pill: { backgroundColor: 'rgba(215,176,106,0.15)', borderRadius: 12, padding: 12 },
  pillText: { color: GOLD, fontSize: 14, fontWeight: '600' },
  label: { color: '#fff', fontSize: 15, fontWeight: '700', marginTop: 4 },
  row: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderColor: 'rgba(255,255,255,0.35)', borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10, minHeight: 44, justifyContent: 'center' },
  chipText: { color: '#fff', fontSize: 14 },
  btn: { borderRadius: 14, paddingHorizontal: 18, paddingVertical: 14, minHeight: 48, justifyContent: 'center', flexGrow: 1, alignItems: 'center' },
  btnGold: { backgroundColor: GOLD },
  btnGhost: { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.6)' },
  btnText: { fontSize: 16, fontWeight: '700' },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 10, borderWidth: 2, borderColor: GOLD },
  consent: { borderColor: GOLD },
  cardTitle: { color: NAVY, fontSize: 17, fontWeight: '800' },
  preview: { color: INK, fontSize: 13, lineHeight: 18, backgroundColor: '#F6F7FA', padding: 10, borderRadius: 10 },
  p: { color: INK, fontSize: 15, lineHeight: 21 },
  source: { color: NAVY, fontSize: 13, fontWeight: '700' },
  action: { borderTopWidth: 1, borderTopColor: LINE, paddingTop: 8, gap: 2 },
  actionTitle: { color: NAVY, fontSize: 16, fontWeight: '700' },
  ok: { color: '#1E6B3A', fontSize: 13 },
  warn: { color: '#8A4B00', fontSize: 13 },
  error: { color: '#fff', backgroundColor: '#9B2C2C', padding: 12, borderRadius: 10 },
  spin: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  spinText: { color: '#fff' },
  fine: { color: 'rgba(255,255,255,0.7)', fontSize: 12, lineHeight: 17, marginTop: 8 },
});
