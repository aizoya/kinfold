// Copied from the web app (../src/samples.js). All samples are fictional.
// FICTIONAL demo documents. Every person, clinic, pharmacy, number and amount is invented.
// 555-01xx numbers are reserved for fiction. No real patient data is ever bundled.

export const SAMPLES = [
  {
    id: 'portal',
    label: { en: 'Patient portal message', es: 'Mensaje del portal' },
    from: 'Valley Heart Clinic (fictional)',
    text: `Message from Dr. Elena Park, Valley Heart Clinic
To: Rosa Delgado (patient)    Sent: Nov 27, 2026

Hi Rosa,
Your echocardiogram from Nov 20 looks stable compared with last year. Your heart's pumping strength (ejection fraction) is 50%, which is in the low-normal range.

Next steps:
1. Please schedule a follow-up visit with me in about 3 months. Our front desk can book it at (555) 0142. Please call by December 12 so we can hold a February spot.
2. Get a fasting blood test (lipid panel) before that visit. Do not eat for 10 hours before the draw. The lab order is already in the system.
3. Keep taking your medicines as prescribed and try to walk 20 minutes most days.

If you notice new swelling in your legs or shortness of breath, call our nurse line right away at (555) 0148.

Dr. Park`,
  },
  {
    id: 'pharmacy',
    label: { en: 'Pharmacy email', es: 'Correo de la farmacia' },
    from: 'Corner Pharmacy (fictional)',
    text: `Corner Pharmacy — Refill ready for pickup

Hello, a prescription for ROSA DELGADO is ready.
Medicine: Lisinopril 10 mg tablets, quantity 30
Price: $8.00 copay
Pickup location: Corner Pharmacy, 1200 Main St.

Please pick it up by December 4, 2026. Prescriptions not picked up within 10 days are returned to stock.
Refills remaining: 0. Ask your doctor for a new prescription before your next refill is due.`,
  },
  {
    id: 'eob',
    label: { en: 'Insurance statement', es: 'Estado de cuenta del seguro' },
    from: 'BrightPath Health Plan (fictional)',
    text: `BrightPath Health Plan — Explanation of Benefits
THIS IS NOT A BILL
Member: Rosa Delgado    Member ID: 4471 2290 18    Statement date: November 18, 2026

Service: Echocardiogram, Nov 20, 2026, Valley Heart Clinic
Amount billed: $1,240.00
Plan discount: $812.00
Plan paid: $383.00
What you may owe the provider: $45.00

If you disagree with this decision, you can file an appeal within 180 days of this statement. Call Member Services at (555) 0190.`,
  },
  {
    id: 'bill',
    label: { en: 'Medical bill', es: 'Factura médica' },
    from: 'Sunrise Imaging (fictional)',
    text: `SUNRISE IMAGING — Statement
Patient: Rosa Delgado      Account: 88-201-7735
Statement date: 11/24/2026

Chest X-ray, 10/30/2026 ................ $182.40
Insurance payments ..................... $0.00
Amount due: $182.40
Please pay by: 12/15/2026

Our records show your insurance has not been billed. If you have insurance, call us at (555) 0177 to update it before paying.
Payment plans are available.`,
  },
  {
    id: 'carta',
    label: { en: 'Letter in Spanish', es: 'Carta en español' },
    from: 'Clínica Familiar del Valle (ficticia)',
    text: `Clínica Familiar del Valle
Estimada Sra. Rosa Delgado:

Le recordamos su cita de control de diabetes el martes 8 de diciembre de 2026 a las 9:30 a. m. con la Dra. Inés Romero.
Por favor traiga todas sus medicinas en sus envases originales y su tarjeta del seguro.
Llegue 15 minutos antes para registrarse.
Si necesita cambiar la cita, llámenos al (555) 0163 al menos 24 horas antes.

Atentamente,
Clínica Familiar del Valle`,
  },
];
