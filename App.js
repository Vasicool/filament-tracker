import { useState, useEffect, useRef } from "react";
import { firebaseGet, firebaseSet } from "./firebase";

const MATERIALS = [
  "PLA","PLA+","PLA Matte","PLA Silk","PLA-CF",
  "PETG","PETG-CF","PETG Translucent",
  "ABS","ASA",
  "TPU 95A","TPU 87A","TPE",
  "PA (Nylon)","PA-CF","PA-GF",
  "PC (Polycarbonate)","PC-ABS",
  "PVA","HIPS","Breakaway",
  "PP (Polypropylene)",
  "PEEK","PEI (ULTEM)",
  "Wood-Fill","Metal-Fill","Glow-in-Dark",
  "Marble","Rainbow","Other"
];

const COLORS = [
  { name:"White", hex:"#F5F5F5" },{ name:"Black", hex:"#1A1A1A" },
  { name:"Gray", hex:"#808080" },{ name:"Silver", hex:"#C0C0C0" },
  { name:"Red", hex:"#E53935" },{ name:"Dark Red", hex:"#8B0000" },
  { name:"Orange", hex:"#FF6D00" },{ name:"Yellow", hex:"#FFD600" },
  { name:"Lime", hex:"#76FF03" },{ name:"Green", hex:"#2E7D32" },
  { name:"Teal", hex:"#00897B" },{ name:"Cyan", hex:"#00BCD4" },
  { name:"Blue", hex:"#1565C0" },{ name:"Light Blue", hex:"#42A5F5" },
  { name:"Purple", hex:"#7B1FA2" },{ name:"Pink", hex:"#EC407A" },
  { name:"Brown", hex:"#5D4037" },{ name:"Beige", hex:"#F5DEB3" },
  { name:"Gold", hex:"#FFD700" },{ name:"Transparent", hex:"#E8F5FF" },
  { name:"Natural", hex:"#F2E6D0" },
  { name:"Multi / Rainbow", hex:"linear-gradient(90deg,red,orange,yellow,green,blue,purple)" },
  { name:"Custom", hex:"#AAAAAA" },
];

const AMS_SLOTS = 4;
const DEFAULT_PRINTER_COUNT = 10;

function emptySlot() {
  return { material:"", color:"", colorHex:"", remaining:100, note:"" };
}
function defaultPrinter(id) {
  return { id, name:`Bambu Labs X1C #${id}`, hasAMS:true, ams:Array.from({length:AMS_SLOTS},emptySlot), single:emptySlot() };
}
function defaultState(count=DEFAULT_PRINTER_COUNT) {
  return { printers:Array.from({length:count},(_,i)=>defaultPrinter(i+1)), printerCount:count, lastUpdated:null, updatedBy:"", logoImg:null, bannerImg:null };
}

const colorStyle = (hex) => {
  if (!hex) return { background:"#2a2a2a" };
  if (hex.startsWith("linear")) return { backgroundImage:hex };
  return { background:hex };
};

// Compress image to base64 under ~180KB for Firebase
function compressImage(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let w = img.width, h = img.height;
        const maxPx = 400;
        if (w > maxPx || h > maxPx) {
          if (w > h) { h = Math.round(h * maxPx / w); w = maxPx; }
          else { w = Math.round(w * maxPx / h); h = maxPx; }
        }
        canvas.width = w; canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        let quality = 0.75;
        let dataUrl = canvas.toDataURL("image/jpeg", quality);
        while (dataUrl.length > 180*1024 && quality > 0.2) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL("image/jpeg", quality);
        }
        resolve(dataUrl);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// ── Collect all active slots across all printers ──
function collectAllSlots(printers) {
  const slots = [];
  printers.forEach(printer => {
    if (printer.hasAMS) {
      printer.ams.forEach((slot, si) => {
        if (slot.material) slots.push({ ...slot, printerName: printer.name, location: `AMS ${si+1}` });
      });
    } else {
      if (printer.single.material) slots.push({ ...printer.single, printerName: printer.name, location: "Direct Spool" });
    }
  });
  return slots;
}

// ─── METRICS PAGE ─────────────────────────────────────────────────────────────
function MetricsPage({ data }) {
  const allSlots = collectAllSlots(data.printers);
  const totalPrinters = data.printers.length;
  const activePrinters = data.printers.filter(p => {
    if (p.hasAMS) return p.ams.some(s => s.material);
    return p.single.material;
  }).length;
  const totalSlots = data.printers.reduce((acc, p) => acc + (p.hasAMS ? AMS_SLOTS : 1), 0);
  const filledSlots = allSlots.length;
  const emptySlots = totalSlots - filledSlots;
  const lowSlots = allSlots.filter(s => s.remaining < 25);
  const amsCount = data.printers.filter(p => p.hasAMS).length;
  const directCount = data.printers.filter(p => !p.hasAMS).length;

  // Group by material
  const byMaterial = {};
  allSlots.forEach(s => {
    if (!byMaterial[s.material]) byMaterial[s.material] = { count:0, slots:[], totalRemaining:0 };
    byMaterial[s.material].count++;
    byMaterial[s.material].slots.push(s);
    byMaterial[s.material].totalRemaining += s.remaining;
  });
  const materialList = Object.entries(byMaterial).sort((a,b) => b[1].count - a[1].count);

  // Group by color
  const byColor = {};
  allSlots.forEach(s => {
    if (!byColor[s.color]) byColor[s.color] = { count:0, hex:s.colorHex };
    byColor[s.color].count++;
  });
  const colorList = Object.entries(byColor).sort((a,b) => b[1].count - a[1].count);

  // Per printer summary
  const printerSummary = data.printers.map(p => {
    const slots = p.hasAMS ? p.ams : [p.single];
    const filled = slots.filter(s => s.material);
    const avgRemaining = filled.length ? Math.round(filled.reduce((a,s) => a + s.remaining, 0) / filled.length) : 0;
    const hasLow = filled.some(s => s.remaining < 25);
    return { ...p, filledCount: filled.length, totalSlots: slots.length, avgRemaining, hasLow, filledSlots: filled };
  });

  const statBox = (value, label, color="#ff6b35", sub=null) => (
    <div style={{ background:"#111", border:"1px solid #1e1e1e", borderRadius:12, padding:"18px 20px", display:"flex", flexDirection:"column", gap:4 }}>
      <div style={{ fontSize:32, fontWeight:900, color, letterSpacing:2 }}>{value}</div>
      <div style={{ fontSize:10, color:"#555", letterSpacing:2 }}>{label}</div>
      {sub && <div style={{ fontSize:10, color:"#444", marginTop:2 }}>{sub}</div>}
    </div>
  );

  return (
    <div style={{ padding:"20px", fontFamily:"'Courier New', monospace" }}>

      {/* Overview Stats */}
      <div style={{ fontSize:11, color:"#ff6b35", letterSpacing:3, marginBottom:16, display:"flex", alignItems:"center", gap:8 }}>
        <span>◈</span> OVERVIEW
      </div>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(150px,1fr))", gap:12, marginBottom:28 }}>
        {statBox(totalPrinters, "TOTAL PRINTERS")}
        {statBox(activePrinters, "ACTIVE PRINTERS", "#00e676", `${totalPrinters - activePrinters} idle`)}
        {statBox(filledSlots, "LOADED SPOOLS", "#ff6b35", `of ${totalSlots} slots`)}
        {statBox(emptySlots, "EMPTY SLOTS", "#444")}
        {statBox(lowSlots.length, "LOW FILAMENT", "#f44336", "< 25% remaining")}
        {statBox(amsCount, "AMS PRINTERS", "#42A5F5", `${directCount} direct spool`)}
      </div>

      {/* Low Filament Alerts */}
      {lowSlots.length > 0 && (
        <>
          <div style={{ fontSize:11, color:"#f44336", letterSpacing:3, marginBottom:12, display:"flex", alignItems:"center", gap:8 }}>
            <span>⚠</span> LOW FILAMENT ALERTS
          </div>
          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(260px,1fr))", gap:10, marginBottom:28 }}>
            {lowSlots.map((s, i) => (
              <div key={i} style={{ background:"#1a0a0a", border:"1px solid #f4433644", borderRadius:10, padding:"12px 14px", display:"flex", alignItems:"center", gap:12 }}>
                <div style={{ width:12, height:12, borderRadius:"50%", ...colorStyle(s.colorHex), flexShrink:0 }} />
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:12, fontWeight:700, color:"#fff" }}>{s.material} · {s.color}</div>
                  <div style={{ fontSize:10, color:"#888", marginTop:2 }}>{s.printerName} — {s.location}</div>
                  <div style={{ height:4, background:"#333", borderRadius:2, marginTop:6, overflow:"hidden" }}>
                    <div style={{ height:"100%", width:`${s.remaining}%`, background:"#f44336", borderRadius:2 }} />
                  </div>
                </div>
                <div style={{ fontSize:18, fontWeight:900, color:"#f44336", flexShrink:0 }}>{s.remaining}%</div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Filament by Material */}
      <div style={{ fontSize:11, color:"#ff6b35", letterSpacing:3, marginBottom:12, display:"flex", alignItems:"center", gap:8 }}>
        <span>◈</span> FILAMENT BY MATERIAL
      </div>
      {materialList.length === 0 ? (
        <div style={{ color:"#333", fontSize:12, marginBottom:28 }}>No filament loaded yet.</div>
      ) : (
        <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(280px,1fr))", gap:10, marginBottom:28 }}>
          {materialList.map(([mat, info]) => {
            const avg = Math.round(info.totalRemaining / info.count);
            return (
              <div key={mat} style={{ background:"#111", border:"1px solid #1e1e1e", borderRadius:12, padding:"14px 16px" }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
                  <div style={{ fontSize:14, fontWeight:900, color:"#fff" }}>{mat}</div>
                  <div style={{ fontSize:11, color:"#ff6b35", fontWeight:700 }}>{info.count} SPOOL{info.count>1?"S":""}</div>
                </div>
                {/* Color swatches */}
                <div style={{ display:"flex", flexWrap:"wrap", gap:4, marginBottom:8 }}>
                  {info.slots.map((s, i) => (
                    <div key={i} title={`${s.color} — ${s.printerName}`} style={{ display:"flex", alignItems:"center", gap:4, background:"#1a1a1a", borderRadius:6, padding:"3px 7px" }}>
                      <div style={{ width:8, height:8, borderRadius:"50%", ...colorStyle(s.colorHex), flexShrink:0 }} />
                      <span style={{ fontSize:9, color:"#888" }}>{s.color}</span>
                    </div>
                  ))}
                </div>
                {/* Avg remaining bar */}
                <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                  <div style={{ flex:1, height:5, background:"#222", borderRadius:3, overflow:"hidden" }}>
                    <div style={{ height:"100%", width:`${avg}%`, borderRadius:3, background: avg > 50 ? "#00e676" : avg > 25 ? "#ffab40" : "#f44336" }} />
                  </div>
                  <span style={{ fontSize:10, color:"#666", flexShrink:0 }}>avg {avg}%</span>
                </div>
                {/* Printer list */}
                <div style={{ marginTop:8, display:"flex", flexDirection:"column", gap:3 }}>
                  {info.slots.map((s, i) => (
                    <div key={i} style={{ display:"flex", justifyContent:"space-between", fontSize:9, color:"#555" }}>
                      <span>{s.printerName} · {s.location}</span>
                      <span style={{ color: s.remaining < 25 ? "#f44336" : "#555" }}>{s.remaining}%</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Filament by Color */}
      <div style={{ fontSize:11, color:"#ff6b35", letterSpacing:3, marginBottom:12, display:"flex", alignItems:"center", gap:8 }}>
        <span>◈</span> FILAMENT BY COLOR
      </div>
      {colorList.length === 0 ? (
        <div style={{ color:"#333", fontSize:12, marginBottom:28 }}>No filament loaded yet.</div>
      ) : (
        <div style={{ display:"flex", flexWrap:"wrap", gap:10, marginBottom:28 }}>
          {colorList.map(([color, info]) => (
            <div key={color} style={{ background:"#111", border:"1px solid #1e1e1e", borderRadius:10, padding:"10px 14px", display:"flex", alignItems:"center", gap:10, minWidth:140 }}>
              <div style={{ width:20, height:20, borderRadius:"50%", ...colorStyle(info.hex), border:"2px solid #333", flexShrink:0 }} />
              <div>
                <div style={{ fontSize:12, fontWeight:700, color:"#fff" }}>{color}</div>
                <div style={{ fontSize:10, color:"#555" }}>{info.count} spool{info.count>1?"s":""}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Per Printer Breakdown */}
      <div style={{ fontSize:11, color:"#ff6b35", letterSpacing:3, marginBottom:12, display:"flex", alignItems:"center", gap:8 }}>
        <span>◈</span> PER PRINTER BREAKDOWN
      </div>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(280px,1fr))", gap:10 }}>
        {printerSummary.map((p, pi) => (
          <div key={p.id} style={{ background:"#111", border:`1px solid ${p.hasLow ? "#f4433633" : "#1e1e1e"}`, borderRadius:12, padding:"14px 16px" }}>
            <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:10 }}>
              <div style={{ width:24, height:24, borderRadius:6, background:"#ff6b35", display:"flex", alignItems:"center", justifyContent:"center", fontSize:11, fontWeight:900, color:"#fff", flexShrink:0 }}>{pi+1}</div>
              <div style={{ flex:1 }}>
                <div style={{ fontSize:12, fontWeight:900, color:"#fff" }}>{p.name}</div>
                <div style={{ fontSize:9, color:"#444", letterSpacing:1, marginTop:2 }}>{p.hasAMS ? "AMS" : "DIRECT"} · {p.filledCount}/{p.totalSlots} SLOTS LOADED</div>
              </div>
              {p.hasLow && <div style={{ fontSize:9, color:"#f44336", border:"1px solid #f4433644", borderRadius:4, padding:"2px 6px" }}>LOW</div>}
            </div>
            {/* Mini slot bars */}
            <div style={{ display:"flex", flexDirection:"column", gap:5 }}>
              {p.filledSlots.length === 0 ? (
                <div style={{ fontSize:10, color:"#333" }}>— no filament loaded —</div>
              ) : p.filledSlots.map((s, i) => (
                <div key={i} style={{ display:"flex", alignItems:"center", gap:8 }}>
                  <div style={{ width:8, height:8, borderRadius:"50%", ...colorStyle(s.colorHex), flexShrink:0 }} />
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ display:"flex", justifyContent:"space-between", marginBottom:2 }}>
                      <span style={{ fontSize:9, color:"#aaa" }}>{s.material} · {s.color}</span>
                      <span style={{ fontSize:9, color: s.remaining<25?"#f44336":s.remaining<50?"#ffab40":"#00e676" }}>{s.remaining}%</span>
                    </div>
                    <div style={{ height:4, background:"#222", borderRadius:2, overflow:"hidden" }}>
                      <div style={{ height:"100%", width:`${s.remaining}%`, borderRadius:2, background: s.remaining>50?"#00e676":s.remaining>25?"#ffab40":"#f44336" }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {/* Overall avg */}
            {p.filledSlots.length > 0 && (
              <div style={{ marginTop:10, paddingTop:8, borderTop:"1px solid #1a1a1a", display:"flex", justifyContent:"space-between" }}>
                <span style={{ fontSize:9, color:"#444" }}>AVG REMAINING</span>
                <span style={{ fontSize:9, color: p.avgRemaining<25?"#f44336":p.avgRemaining<50?"#ffab40":"#00e676", fontWeight:700 }}>{p.avgRemaining}%</span>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── SETTINGS PAGE ────────────────────────────────────────────────────────────
function SettingsPage({ data, onSave, saving }) {
  const [printerCount, setPrinterCount] = useState(data.printers.length);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const logoRef = useRef();
  const bannerRef = useRef();

  const handleImg = async (e, field, setUploading) => {
    const file = e.target.files[0];
    if (!file) return;
    setUploading(true);
    const compressed = await compressImage(file);
    await onSave({ ...data, [field]: compressed });
    setUploading(false);
  };

  const clearImg = async (field) => {
    await onSave({ ...data, [field]: null });
  };

  const applyPrinterCount = () => {
    const count = parseInt(printerCount);
    if (isNaN(count) || count < 1 || count > 50) return alert("Enter 1–50.");
    const newData = JSON.parse(JSON.stringify(data));
    const current = newData.printers.length;
    if (count > current) {
      for (let i = current + 1; i <= count; i++) newData.printers.push(defaultPrinter(i));
    } else {
      newData.printers = newData.printers.slice(0, count);
    }
    newData.printerCount = count;
    onSave(newData);
  };

  const imgBox = (field, label, img, uploading, ref, setUploading) => (
    <div style={{ flex:1, minWidth:200 }}>
      <div style={{ fontSize:10, color:"#888", letterSpacing:2, marginBottom:8 }}>{label}</div>
      <div onClick={() => ref.current?.click()} style={{
        width:"100%", height:110, borderRadius:12,
        border:`2px dashed ${img ? "#ff6b35" : "#2a2a2a"}`,
        background:"#161616", display:"flex", alignItems:"center", justifyContent:"center",
        cursor:"pointer", overflow:"hidden", marginBottom:8, transition:"border 0.2s"
      }}>
        {img
          ? <img src={img} alt={label} style={{ width:"100%", height:"100%", objectFit:"contain" }} />
          : <div style={{ textAlign:"center", color:"#333", fontSize:10, letterSpacing:1 }}>
              {uploading ? "⟳ UPLOADING..." : "CLICK TO UPLOAD"}
            </div>
        }
        <input ref={ref} type="file" accept="image/*" onChange={e => handleImg(e, field, setUploading)} style={{ display:"none" }} />
      </div>
      <div style={{ display:"flex", gap:8 }}>
        <button onClick={() => ref.current?.click()} style={{
          flex:1, background:"#1a1a1a", color:"#ff6b35", border:"1px solid #ff6b3544",
          borderRadius:8, padding:"8px 0", fontSize:10, cursor:"pointer",
          fontFamily:"'Courier New', monospace", letterSpacing:1, fontWeight:700
        }}>⬆ {img ? "CHANGE" : "UPLOAD"}</button>
        {img && (
          <button onClick={() => clearImg(field)} style={{
            background:"#1a1a1a", color:"#f44336", border:"1px solid #f4433644",
            borderRadius:8, padding:"8px 12px", fontSize:10, cursor:"pointer",
            fontFamily:"'Courier New', monospace"
          }}>✕ REMOVE</button>
        )}
      </div>
    </div>
  );

  return (
    <div style={{ padding:"20px", fontFamily:"'Courier New', monospace", maxWidth:700 }}>

      {/* IMAGES */}
      <div style={{ fontSize:11, color:"#ff6b35", letterSpacing:3, marginBottom:16 }}>◈ HEADER IMAGES</div>
      <div style={{ background:"#111", border:"1px solid #1e1e1e", borderRadius:14, padding:"20px", marginBottom:24 }}>
        <div style={{ fontSize:10, color:"#555", marginBottom:20, letterSpacing:1, lineHeight:1.8 }}>
          These images appear in the top-right of the header on every page.<br/>
          They are saved to Firebase and will never disappear on refresh.
        </div>
        <div style={{ display:"flex", gap:20, flexWrap:"wrap" }}>
          {imgBox("logoImg", "COMPANY LOGO", data.logoImg, uploadingLogo, logoRef, setUploadingLogo)}
          {imgBox("bannerImg", "CUSTOM IMAGE", data.bannerImg, uploadingBanner, bannerRef, setUploadingBanner)}
        </div>
      </div>

      {/* PRINTER COUNT */}
      <div style={{ fontSize:11, color:"#ff6b35", letterSpacing:3, marginBottom:16 }}>◈ PRINTER FLEET</div>
      <div style={{ background:"#111", border:"1px solid #1e1e1e", borderRadius:14, padding:"20px", marginBottom:24 }}>
        <div style={{ fontSize:10, color:"#555", marginBottom:16, letterSpacing:1 }}>
          Adjust the total number of printers. Adding new printers appends them to the end. Removing trims from the end.
        </div>
        <div style={{ display:"flex", gap:12, alignItems:"center", flexWrap:"wrap" }}>
          <div style={{ fontSize:10, color:"#888", letterSpacing:1 }}>NUMBER OF PRINTERS:</div>
          <input type="number" min={1} max={50} value={printerCount}
            onChange={e => setPrinterCount(e.target.value)}
            style={{ width:70, background:"#1a1a1a", border:"1px solid #333", borderRadius:8, padding:"8px 12px", color:"#fff", fontSize:16, fontFamily:"inherit" }} />
          <button onClick={applyPrinterCount} style={{
            background:"#ff6b35", color:"#fff", border:"none", borderRadius:8,
            padding:"8px 20px", fontWeight:900, fontSize:11, cursor:"pointer",
            fontFamily:"'Courier New', monospace", letterSpacing:2
          }}>APPLY</button>
          <span style={{ fontSize:10, color:"#444" }}>CURRENT: {data.printers.length} · MAX: 50</span>
        </div>
      </div>

      {/* DATABASE INFO */}
      <div style={{ fontSize:11, color:"#ff6b35", letterSpacing:3, marginBottom:16 }}>◈ DATABASE</div>
      <div style={{ background:"#111", border:"1px solid #1e1e1e", borderRadius:14, padding:"20px" }}>
        <div style={{ fontSize:10, color:"#555", letterSpacing:1, lineHeight:2 }}>
          <div>DATABASE: <span style={{ color:"#888" }}>Firebase Realtime Database</span></div>
          <div>SYNC INTERVAL: <span style={{ color:"#888" }}>Every 5 seconds</span></div>
          <div>LAST UPDATED BY: <span style={{ color:"#888" }}>{data.updatedBy || "—"}</span></div>
          <div>LAST UPDATED AT: <span style={{ color:"#888" }}>{data.lastUpdated ? new Date(data.lastUpdated).toLocaleString() : "—"}</span></div>
        </div>
        {saving && <div style={{ marginTop:12, fontSize:10, color:"#ffab40", letterSpacing:1 }}>↑ SAVING TO FIREBASE...</div>}
      </div>
    </div>
  );
}

// ─── Slot Card ────────────────────────────────────────────────────────────────
function SlotCard({ slot, label, onEdit, readOnly, fullWidth=false }) {
  const filled = slot.material && slot.color;
  return (
    <div onClick={() => !readOnly && onEdit()} style={{
      background: filled ? (slot.colorHex?.startsWith("linear") ? undefined : slot.colorHex+"22") : "#1a1a1a",
      backgroundImage: filled && slot.colorHex?.startsWith("linear") ? slot.colorHex : undefined,
      border:`2px solid ${filled ? slot.colorHex||"#555" : "#333"}`,
      borderRadius:10, padding:"10px 12px", cursor:readOnly?"default":"pointer",
      transition:"all 0.2s", minHeight:fullWidth?68:80,
      display:"flex", flexDirection:fullWidth?"row":"column",
      alignItems:fullWidth?"center":"flex-start",
      gap:fullWidth?14:4, position:"relative", overflow:"hidden",
    }}>
      <div style={{ position:"absolute", top:5, right:8, fontSize:9, fontFamily:"monospace", fontWeight:700, color:"#555", letterSpacing:1 }}>{label}</div>
      {filled ? (
        <>
          <div style={{ display:"flex", alignItems:"center", gap:6, marginTop:fullWidth?0:4, flexShrink:0 }}>
            <div style={{ width:16, height:16, borderRadius:"50%", ...colorStyle(slot.colorHex), border:"2px solid #ffffff44", flexShrink:0 }} />
            <span style={{ fontWeight:700, fontSize:12, color:"#fff", fontFamily:"'Courier New', monospace" }}>{slot.material}</span>
          </div>
          <div style={{ fontSize:11, color:"#aaa", fontFamily:"'Courier New', monospace", flexShrink:0 }}>{slot.color}</div>
          <div style={{ flex:fullWidth?1:undefined, width:fullWidth?undefined:"100%", marginTop:fullWidth?0:4 }}>
            <div style={{ height:5, background:"#333", borderRadius:3, overflow:"hidden" }}>
              <div style={{ height:"100%", borderRadius:3, width:`${slot.remaining}%`, background:slot.remaining>50?"#00e676":slot.remaining>20?"#ffab40":"#f44336", transition:"width 0.5s" }} />
            </div>
            <div style={{ fontSize:10, color:"#888", marginTop:2, fontFamily:"monospace" }}>{slot.remaining}% left</div>
          </div>
          {slot.note && <div style={{ fontSize:10, color:"#ffab40", fontStyle:"italic", marginTop:fullWidth?0:2, flexShrink:0 }}>📝 {slot.note}</div>}
        </>
      ) : (
        <div style={{ color:"#444", fontSize:12, fontFamily:"monospace", margin:"auto", textAlign:"center" }}>
          {readOnly ? "— empty —" : "+ Add Filament"}
        </div>
      )}
    </div>
  );
}

// ─── Edit Modal ───────────────────────────────────────────────────────────────
function EditModal({ slot, title, onSave, onClose, onClear }) {
  const [form, setForm] = useState({ ...slot });
  const set = (k,v) => setForm(f => ({...f,[k]:v}));
  return (
    <div style={{ position:"fixed", inset:0, background:"#000000cc", zIndex:1000, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }} onClick={onClose}>
      <div onClick={e=>e.stopPropagation()} style={{ background:"#111", border:"2px solid #333", borderRadius:16, padding:28, width:"100%", maxWidth:480, maxHeight:"90vh", overflowY:"auto", fontFamily:"'Courier New', monospace" }}>
        <div style={{ fontSize:18, fontWeight:900, color:"#ff6b35", marginBottom:4, letterSpacing:2 }}>✦ EDIT FILAMENT</div>
        <div style={{ fontSize:10, color:"#555", marginBottom:20, letterSpacing:1 }}>{title}</div>

        <label style={{ color:"#888", fontSize:11, letterSpacing:1 }}>MATERIAL</label>
        <select value={form.material} onChange={e=>set("material",e.target.value)}
          style={{ width:"100%", marginBottom:14, marginTop:4, background:"#1a1a1a", color:"#fff", border:"1px solid #333", borderRadius:8, padding:"8px 12px", fontFamily:"inherit", fontSize:13 }}>
          <option value="">— Select Material —</option>
          {MATERIALS.map(m=><option key={m} value={m}>{m}</option>)}
        </select>

        <label style={{ color:"#888", fontSize:11, letterSpacing:1 }}>COLOR</label>
        <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginTop:6, marginBottom:14 }}>
          {COLORS.map(c=>(
            <div key={c.name} onClick={()=>{set("color",c.name);set("colorHex",c.hex);}} title={c.name}
              style={{ width:26, height:26, borderRadius:6, cursor:"pointer", ...colorStyle(c.hex), border:form.color===c.name?"3px solid #ff6b35":"2px solid #333", boxShadow:form.color===c.name?"0 0 0 2px #ff6b3566":"none", transition:"all 0.15s" }} />
          ))}
        </div>
        {form.color && <div style={{ fontSize:12, color:"#aaa", marginBottom:14 }}>Selected: <span style={{ color:"#fff", fontWeight:700 }}>{form.color}</span></div>}

        <label style={{ color:"#888", fontSize:11, letterSpacing:1 }}>REMAINING (%)</label>
        <div style={{ display:"flex", alignItems:"center", gap:10, marginTop:4, marginBottom:14 }}>
          <input type="range" min={0} max={100} value={form.remaining} onChange={e=>set("remaining",+e.target.value)} style={{ flex:1, accentColor:"#ff6b35" }} />
          <span style={{ color:"#fff", fontWeight:700, width:40, textAlign:"right" }}>{form.remaining}%</span>
        </div>

        <label style={{ color:"#888", fontSize:11, letterSpacing:1 }}>NOTE (optional)</label>
        <input value={form.note} onChange={e=>set("note",e.target.value)} placeholder="e.g. Low quality batch, reserved..."
          style={{ width:"100%", marginTop:4, marginBottom:20, background:"#1a1a1a", color:"#fff", border:"1px solid #333", borderRadius:8, padding:"8px 12px", fontFamily:"inherit", fontSize:13, boxSizing:"border-box" }} />

        <div style={{ display:"flex", gap:10 }}>
          <button onClick={()=>onSave(form)} style={{ flex:1, background:"#ff6b35", color:"#fff", border:"none", borderRadius:8, padding:"10px 0", fontWeight:900, fontSize:13, cursor:"pointer", letterSpacing:1, fontFamily:"inherit" }}>SAVE</button>
          <button onClick={onClear} style={{ background:"#1a1a1a", color:"#f44336", border:"1px solid #f44336", borderRadius:8, padding:"10px 16px", fontWeight:700, fontSize:13, cursor:"pointer", fontFamily:"inherit" }}>CLEAR</button>
          <button onClick={onClose} style={{ background:"#1a1a1a", color:"#888", border:"1px solid #333", borderRadius:8, padding:"10px 16px", fontWeight:700, fontSize:13, cursor:"pointer", fontFamily:"inherit" }}>CANCEL</button>
        </div>
      </div>
    </div>
  );
}

function AMSToggle({ enabled, onChange, readOnly }) {
  return (
    <div onClick={()=>!readOnly&&onChange(!enabled)}
      style={{ display:"flex", alignItems:"center", gap:7, cursor:readOnly?"default":"pointer", userSelect:"none", padding:"4px 10px", borderRadius:20, border:`1px solid ${enabled?"#ff6b35":"#2a2a2a"}`, background:enabled?"#ff6b3514":"#161616", transition:"all 0.25s", flexShrink:0 }}>
      <div style={{ width:30, height:16, borderRadius:8, background:enabled?"#ff6b35":"#2a2a2a", position:"relative", transition:"background 0.25s", flexShrink:0 }}>
        <div style={{ position:"absolute", top:3, left:enabled?15:3, width:10, height:10, borderRadius:"50%", background:"#fff", transition:"left 0.25s", boxShadow:"0 1px 3px #0008" }} />
      </div>
      <span style={{ fontSize:9, fontFamily:"'Courier New', monospace", fontWeight:900, letterSpacing:1.5, color:enabled?"#ff6b35":"#444", transition:"color 0.25s" }}>AMS</span>
    </div>
  );
}

function PrinterNameEditor({ name, onChange, readOnly }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(name);
  const ref = useRef();
  useEffect(()=>{setVal(name);},[name]);
  useEffect(()=>{if(editing&&ref.current)ref.current.focus();},[editing]);
  const confirm = ()=>{onChange(val);setEditing(false);};
  if(readOnly||!editing) return (
    <span onClick={()=>!readOnly&&setEditing(true)} title={readOnly?"":"Click to rename"}
      style={{ cursor:readOnly?"default":"text", fontWeight:900, fontSize:13, color:"#fff", fontFamily:"'Courier New', monospace", letterSpacing:1, borderBottom:readOnly?"none":"1px dashed #383838" }}>{name}</span>
  );
  return (
    <input ref={ref} value={val} onChange={e=>setVal(e.target.value)} onBlur={confirm} onKeyDown={e=>e.key==="Enter"&&confirm()}
      style={{ background:"transparent", border:"none", borderBottom:"2px solid #ff6b35", color:"#fff", fontSize:13, fontWeight:900, fontFamily:"'Courier New', monospace", letterSpacing:1, outline:"none", width:"100%" }} />
  );
}

function PrinterCard({ printer, pi, onEdit, onToggleAMS, onRename, readOnly }) {
  return (
    <div style={{ background:"#111", border:"1px solid #1e1e1e", borderRadius:14, overflow:"hidden", boxShadow:"0 4px 20px #00000055" }}>
      <div style={{ background:"#161616", borderBottom:"1px solid #222", padding:"10px 14px", display:"flex", alignItems:"center", gap:10 }}>
        <div style={{ width:26, height:26, borderRadius:6, flexShrink:0, background:"#ff6b35", display:"flex", alignItems:"center", justifyContent:"center", fontSize:11, fontWeight:900, color:"#fff" }}>{pi+1}</div>
        <div style={{ flex:1, minWidth:0 }}>
          <PrinterNameEditor name={printer.name} onChange={n=>onRename(pi,n)} readOnly={readOnly} />
        </div>
        <AMSToggle enabled={printer.hasAMS} onChange={v=>onToggleAMS(pi,v)} readOnly={readOnly} />
      </div>
      <div style={{ padding:12 }}>
        {printer.hasAMS ? (
          <>
            <div style={{ fontSize:9, color:"#ff6b3555", letterSpacing:2, marginBottom:8, fontFamily:"monospace" }}>◈ AMS UNIT — 4 SLOTS</div>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
              {printer.ams.map((slot,si)=>(
                <SlotCard key={si} slot={slot} label={`AMS ${si+1}`} onEdit={()=>onEdit(pi,si,"ams")} readOnly={readOnly} />
              ))}
            </div>
          </>
        ) : (
          <>
            <div style={{ fontSize:9, color:"#444", letterSpacing:2, marginBottom:8, fontFamily:"monospace" }}>○ DIRECT SPOOL — NO AMS</div>
            <SlotCard slot={printer.single} label="SPOOL" onEdit={()=>onEdit(pi,0,"single")} readOnly={readOnly} fullWidth />
          </>
        )}
      </div>
    </div>
  );
}

// ─── MAIN APP ─────────────────────────────────────────────────────────────────
export default function App() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);
  const [readOnly, setReadOnly] = useState(false);
  const [editorName, setEditorName] = useState("");
  const [page, setPage] = useState("tracker"); // "tracker" | "metrics" | "settings"
  const [saving, setSaving] = useState(false);
  const [lastSync, setLastSync] = useState(null);
  const [connectionOk, setConnectionOk] = useState(true);
  const pollRef = useRef();

  const loadData = async () => {
    const raw = await firebaseGet();
    if (raw) {
      if (raw.printers) {
        raw.printers = raw.printers.map(p => ({
          hasAMS:true, single:emptySlot(), ...p,
          ams: p.ams || Array.from({length:AMS_SLOTS},emptySlot),
        }));
      }
      setData(raw);
      setConnectionOk(true);
    } else {
      if (!data) setData(defaultState());
      setConnectionOk(false);
    }
    setLastSync(new Date().toLocaleTimeString());
    setLoading(false);
  };

  useEffect(()=>{
    loadData();
    pollRef.current = setInterval(loadData, 5000);
    return ()=>clearInterval(pollRef.current);
  // eslint-disable-next-line
  },[]);

  const saveData = async (newData) => {
    setSaving(true);
    const payload = { ...newData, lastUpdated:new Date().toISOString(), updatedBy:editorName||"Anonymous" };
    const ok = await firebaseSet(payload);
    if (ok) setData(payload);
    else alert("Save failed — check your internet connection.");
    setLastSync(new Date().toLocaleTimeString());
    setSaving(false);
  };

  const handleSlotSave = (form) => {
    if (!editing) return;
    const newData = JSON.parse(JSON.stringify(data));
    if (editing.mode==="ams") newData.printers[editing.pi].ams[editing.si] = form;
    else newData.printers[editing.pi].single = form;
    saveData(newData); setEditing(null);
  };

  const handleSlotClear = () => {
    if (!editing) return;
    const newData = JSON.parse(JSON.stringify(data));
    if (editing.mode==="ams") newData.printers[editing.pi].ams[editing.si] = emptySlot();
    else newData.printers[editing.pi].single = emptySlot();
    saveData(newData); setEditing(null);
  };

  if (loading) return (
    <div style={{ minHeight:"100vh", background:"#0a0a0a", display:"flex", alignItems:"center", justifyContent:"center", fontFamily:"'Courier New', monospace", color:"#ff6b35", fontSize:18, letterSpacing:3 }}>
      ⟳ CONNECTING TO DATABASE...
    </div>
  );

  const editSlot = editing ? (editing.mode==="ams" ? data.printers[editing.pi].ams[editing.si] : data.printers[editing.pi].single) : null;
  const editTitle = editing ? `${data.printers[editing.pi].name} · ${editing.mode==="ams" ? `AMS SLOT ${editing.si+1}` : "DIRECT SPOOL"}` : "";

  const navBtn = (id, label, icon) => (
    <button onClick={()=>setPage(id)} style={{
      background: page===id ? "#ff6b35" : "#1a1a1a",
      color: page===id ? "#fff" : "#666",
      border: `1px solid ${page===id ? "#ff6b35" : "#2a2a2a"}`,
      borderRadius:8, padding:"6px 14px", fontSize:10, cursor:"pointer",
      fontFamily:"'Courier New', monospace", fontWeight:900, letterSpacing:1,
      transition:"all 0.2s"
    }}>{icon} {label}</button>
  );

  return (
    <div style={{ minHeight:"100vh", background:"#0a0a0a", fontFamily:"'Courier New', monospace", color:"#fff", paddingBottom:60 }}>

      {/* ── HEADER ── */}
      <div style={{ background:"#111", borderBottom:"2px solid #222", padding:"0 20px", display:"flex", alignItems:"center", justifyContent:"space-between", gap:12, minHeight:86, position:"sticky", top:0, zIndex:100 }}>
        <div>
          <div style={{ fontSize:20, fontWeight:900, letterSpacing:4, color:"#ff6b35" }}>◈ FILAMENT TRACKER</div>
          <div style={{ fontSize:10, color:"#555", letterSpacing:2, marginTop:2 }}>
            BAMBU LABS FLEET · LIVE SYNC
            {lastSync && <span style={{ marginLeft:10, color:"#333" }}>⟳ {lastSync}</span>}
            {saving && <span style={{ marginLeft:10, color:"#ffab40" }}>↑ SAVING...</span>}
            {!connectionOk && <span style={{ marginLeft:10, color:"#f44336" }}>⚠ CONNECTION ERROR</span>}
          </div>
        </div>

        {/* Logos — loaded from Firebase, never disappear */}
        <div style={{ display:"flex", gap:10, alignItems:"center", flexShrink:0 }}>
          {data.logoImg && (
            <div style={{ width:88, height:68, borderRadius:10, border:"1px solid #222", overflow:"hidden", flexShrink:0 }}>
              <img src={data.logoImg} alt="Logo" style={{ width:"100%", height:"100%", objectFit:"contain" }} />
            </div>
          )}
          {data.bannerImg && (
            <div style={{ width:88, height:68, borderRadius:10, border:"1px solid #222", overflow:"hidden", flexShrink:0 }}>
              <img src={data.bannerImg} alt="Banner" style={{ width:"100%", height:"100%", objectFit:"contain" }} />
            </div>
          )}
          {!data.logoImg && !data.bannerImg && (
            <button onClick={()=>setPage("settings")} style={{ background:"#161616", color:"#444", border:"1px dashed #2a2a2a", borderRadius:8, padding:"6px 12px", fontSize:9, cursor:"pointer", fontFamily:"inherit", letterSpacing:1 }}>
              + ADD LOGO
            </button>
          )}
        </div>
      </div>

      {/* ── NAV BAR ── */}
      <div style={{ background:"#0e0e0e", borderBottom:"1px solid #1a1a1a", padding:"10px 20px", display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
        <div style={{ display:"flex", gap:8 }}>
          {navBtn("tracker", "TRACKER", "🖨")}
          {navBtn("metrics", "METRICS", "📊")}
          {navBtn("settings", "SETTINGS", "⚙")}
        </div>

        {page === "tracker" && (
          <div style={{ marginLeft:"auto", display:"flex", gap:8, alignItems:"center", flexWrap:"wrap" }}>
            <div style={{ display:"flex", alignItems:"center", gap:6 }}>
              <div style={{ width:7, height:7, borderRadius:"50%", background:saving?"#ffab40":connectionOk?"#00e676":"#f44336", boxShadow:`0 0 6px ${saving?"#ffab40":connectionOk?"#00e676":"#f44336"}`, animation:"pulse 2s infinite" }} />
              <span style={{ fontSize:9, color:"#555", letterSpacing:1 }}>{data.updatedBy ? `LAST: ${data.updatedBy}` : "NO EDITS YET"}</span>
            </div>
            <input value={editorName} onChange={e=>setEditorName(e.target.value)} placeholder="Your name..."
              style={{ background:"#1a1a1a", border:"1px solid #2a2a2a", borderRadius:6, padding:"5px 10px", color:"#aaa", fontSize:11, fontFamily:"inherit", width:120 }} />
            <button onClick={()=>setReadOnly(r=>!r)} style={{
              background:readOnly?"#1a1a1a":"#ff6b35", color:readOnly?"#555":"#fff",
              border:`1px solid ${readOnly?"#333":"#ff6b35"}`, borderRadius:6,
              padding:"5px 12px", fontSize:10, cursor:"pointer", fontFamily:"inherit", fontWeight:700, letterSpacing:1
            }}>{readOnly?"🔒 VIEW ONLY":"✏️ EDITING"}</button>
          </div>
        )}
      </div>

      {/* ── PAGE CONTENT ── */}
      {page === "tracker" && (
        <div style={{ padding:"18px 20px", display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(300px,1fr))", gap:16 }}>
          {data.printers.map((printer, pi) => (
            <PrinterCard key={printer.id} printer={printer} pi={pi}
              onEdit={(pi,si,mode)=>setEditing({pi,si,mode})}
              onToggleAMS={(pi,v)=>{ const nd=JSON.parse(JSON.stringify(data)); nd.printers[pi].hasAMS=v; saveData(nd); }}
              onRename={(pi,n)=>{ const nd=JSON.parse(JSON.stringify(data)); nd.printers[pi].name=n; saveData(nd); }}
              readOnly={readOnly} />
          ))}
        </div>
      )}

      {page === "metrics" && <MetricsPage data={data} />}

      {page === "settings" && <SettingsPage data={data} onSave={saveData} saving={saving} />}

      {/* ── EDIT MODAL ── */}
      {editing && editSlot && (
        <EditModal slot={editSlot} title={editTitle}
          onSave={handleSlotSave} onClear={handleSlotClear} onClose={()=>setEditing(null)} />
      )}

      <style>{`
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.4} }
        * { box-sizing:border-box; }
        input[type=range] { -webkit-appearance:none; height:4px; border-radius:2px; background:#333; }
        input[type=range]::-webkit-slider-thumb { -webkit-appearance:none; width:16px; height:16px; border-radius:50%; background:#ff6b35; cursor:pointer; }
        ::-webkit-scrollbar { width:6px; } ::-webkit-scrollbar-track { background:#0a0a0a; } ::-webkit-scrollbar-thumb { background:#333; border-radius:3px; }
        select option { background:#1a1a1a; }
      `}</style>
    </div>
  );
}
