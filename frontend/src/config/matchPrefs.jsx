import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { getSocket } from '../utils/socketManager';
import { isPayerSearching } from '../utils/mmState';

/*
 * Shared preference icon components.
 * Single source of truth imported by HomePage and ExpertCallsPage.
 * Any change here reflects everywhere automatically.
 */

export const IcoFriends = ({ sz = 14, color = 'currentColor' }) => (
  <svg
    width={sz}
    height={sz}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

export const IcoCasual = ({ sz = 14, color = 'currentColor' }) => (
  <svg
    width={sz}
    height={sz}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M17 8h1a4 4 0 1 1 0 8h-1" />
    <path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8z" />
    <line x1="6" y1="2" x2="6" y2="4" />
    <line x1="10" y1="2" x2="10" y2="4" />
    <line x1="14" y1="2" x2="14" y2="4" />
  </svg>
);

export const IcoRomantic = ({ sz = 14, color = 'currentColor' }) => (
  <svg
    width={sz}
    height={sz}
    viewBox="0 0 24 24"
    fill={color}
    stroke={color}
    strokeWidth="0"
  >
    <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
  </svg>
);

export const IcoOpen = ({ sz = 14, color = 'currentColor' }) => (
  <svg width={sz} height={sz} viewBox="0 0 36 36" fill="none">
    <path
      d="M 18 18 C 18 18, 14 10, 8 10 C 2 10, 2 26, 8 26 C 14 26, 18 18, 18 18 C 18 18, 22 10, 28 10 C 34 10, 34 26, 28 26 C 22 26, 18 18, 18 18 Z"
      stroke={color}
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const IcoChillM = ({ sz = 14, color = 'currentColor' }) => (
  <svg
    width={sz}
    height={sz}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z" />
    <line x1="16" y1="8" x2="2" y2="22" />
    <line x1="17.5" y1="15" x2="9" y2="15" />
  </svg>
);

export const IcoPlayfulM = ({ sz = 14, color = 'currentColor' }) => (
  <svg
    width={sz}
    height={sz}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="12" cy="12" r="10" />
    <path d="M8 14s1.5 2 4 2 4-2 4-2" />
    <line x1="9" y1="9" x2="9.01" y2="9" />
    <line x1="15" y1="9" x2="15.01" y2="9" />
  </svg>
);

export const IcoHypedM = ({ sz = 14, color = 'currentColor' }) => (
  <svg
    width={sz}
    height={sz}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
);

export const IcoLonelyM = ({ sz = 14, color = 'currentColor' }) => (
  <svg
    width={sz}
    height={sz}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
  </svg>
);

export const PREF_PURPOSE_OPTS = [
  {
    value: 'Friends',
    desc: 'Someone to laugh with at 2am',
    icon: (sz, c) => <IcoFriends sz={sz} color={c} />,
  },
  {
    value: 'Casual',
    desc: 'Just talking, no strings at all',
    icon: (sz, c) => <IcoCasual sz={sz} color={c} />,
  },
  {
    value: 'Love',
    desc: 'Maybe this is love',
    icon: (sz, c) => <IcoRomantic sz={sz} color={c} />,
  },
  {
    value: 'Exploring',
    desc: 'No agenda, just open to wherever this goes',
    icon: (sz, c) => <IcoOpen sz={sz} color={c} />,
  },
];

export const PREF_MOOD_OPTS = [
  {
    value: 'Exploring',
    desc: "Open to anything, just seeing what's out there",
    icon: (sz, c) => <IcoChillM sz={sz} color={c} />,
  },
  {
    value: 'Playful',
    desc: "Ready to banter, warn me if you're funny",
    icon: (sz, c) => <IcoPlayfulM sz={sz} color={c} />,
  },
  {
    value: 'Hyped',
    desc: "I'm buzzing, keep up!",
    icon: (sz, c) => <IcoHypedM sz={sz} color={c} />,
  },
  {
    value: 'Lonely',
    desc: "Just don't want to be alone right now",
    icon: (sz, c) => <IcoLonelyM sz={sz} color={c} />,
  },
];

export const PREF_LANGUAGES = [
  'Any',
  // Indian official & regional
  'Assamese',
  'Bengali',
  'Bodo',
  'Dogri',
  'English',
  'Gujarati',
  'Hindi',
  'Kannada',
  'Kashmiri',
  'Konkani',
  'Maithili',
  'Malayalam',
  'Manipuri',
  'Marathi',
  'Nepali',
  'Odia',
  'Punjabi',
  'Sanskrit',
  'Santhali',
  'Sindhi',
  'Tamil',
  'Telugu',
  'Urdu',
  // Other South & Southeast Asian
  'Tulu',
  'Kodava',
  'Bhojpuri',
  'Chhattisgarhi',
  'Haryanvi',
  'Rajasthani',
  'Awadhi',
  'Bundeli',
  'Magahi',
  'Mewari',
  'Garhwali',
  'Kumaoni',
  'Sinhala',
  'Dhivehi',
  'Burmese',
  'Khmer',
  'Lao',
  'Thai',
  'Vietnamese',
  'Tagalog',
  'Javanese',
  'Sundanese',
  'Malay',
  // Additional languages omitted in PDF screenshots (lines ~215-257)
];

export const CITY_LOCALITIES = {
  Hyderabad: {
    North: [
      'Kukatpally',
      'Miyapur',
      'Bachupally',
      'Nizampet',
      'KPHB',
      'Kompally',
      'Medchal',
      'Alwal',
      'Balanagar',
      'Suchitra',
    ],
    South: [
      'Mehdipatnam',
      'Tolichowki',
      'Attapur',
      'Rajendranagar',
      'Shamshabad',
      'Kothapet',
      'Dilsukhnagar',
      'LB Nagar',
      'Vanasthalipuram',
      'Falaknuma',
    ],
    East: [
      'Secunderabad',
      'Uppal',
      'Nacharam',
      'Habsiguda',
      'Tarnaka',
      'ECIL',
      'Malkajgiri',
      'AS Rao Nagar',
      'Boduppal',
      'Ghatkesar',
    ],
    West: [
      'Gachibowli',
      'Madhapur',
      'Kondapur',
      'Hitech City',
      'Nallagandla',
      'Manikonda',
      'Narsingi',
      'Kokapet',
      'Financial District',
      'Tellapur',
    ],
    Central: [
      'Banjara Hills',
      'Jubilee Hills',
      'Ameerpet',
      'Somajiguda',
      'Begumpet',
      'Khairatabad',
      'Nampally',
      'Abids',
      'Himayatnagar',
      'Lakdikapul',
    ],
    Nearby: [
      'Warangal',
      'Karimnagar',
      'Nizamabad',
      'Khammam',
      'Nalgonda',
      'Mahbubnagar',
      'Siddipet',
      'Miryalaguda',
      'Suryapet',
      'Adilabad',
      'Sangareddy',
      'Vikarabad',
    ],
  },
  Bengaluru: {
    North: [
      'Yelahanka',
      'Hebbal',
      'Kalyan Nagar',
      'RT Nagar',
      'Sahakara Nagar',
      'Thanisandra',
      'Jakkur',
      'Devanahalli',
      'Vidyaranyapura',
      'HBR Layout',
    ],
    South: [
      'Koramangala',
      'HSR Layout',
      'BTM Layout',
      'Jayanagar',
      'JP Nagar',
      'Bannerghatta Road',
      'Electronic City',
      'Begur',
      'Hulimavu',
      'Arekere',
    ],
    East: [
      'Indiranagar',
      'Whitefield',
      'Marathahalli',
      'Bellandur',
      'Sarjapur Road',
      'Brookefield',
      'Varthur',
      'Kadugodi',
      'KR Puram',
      'Mahadevapura',
    ],
    West: [
      'Rajajinagar',
      'Malleshwaram',
      'Nagarbhavi',
      'Vijayanagar',
      'Banashankari',
      'Kengeri',
      'Uttarahalli',
      'Mysore Road',
      'Peenya',
      'Yeshwanthpur',
    ],
    Central: [
      'MG Road',
      'Brigade Road',
      'Shivajinagar',
      'Frazer Town',
      'Vasanth Nagar',
      'Cunningham Road',
      'Richmond Town',
      'Lavelle Road',
      'Residency Road',
      'UB City',
    ],
    Nearby: [
      'Mysuru',
      'Mangaluru',
      'Hubli',
      'Dharwad',
      'Tumkur',
      'Kolar',
      'Ramanagara',
      'Hassan',
      'Mandya',
      'Shivamogga',
      'Belagavi',
      'Davanagere',
    ],
  },
  Bangalore: {
    North: [
      'Yelahanka',
      'Hebbal',
      'Kalyan Nagar',
      'RT Nagar',
      'Sahakara Nagar',
      'Thanisandra',
      'Jakkur',
      'Devanahalli',
      'Vidyaranyapura',
      'HBR Layout',
    ],
    South: [
      'Koramangala',
      'HSR Layout',
      'BTM Layout',
      'Jayanagar',
      'JP Nagar',
      'Bannerghatta Road',
      'Electronic City',
      'Begur',
      'Hulimavu',
      'Arekere',
    ],
    East: [
      'Indiranagar',
      'Whitefield',
      'Marathahalli',
      'Bellandur',
      'Sarjapur Road',
      'Brookefield',
      'Varthur',
      'Kadugodi',
      'KR Puram',
      'Mahadevapura',
    ],
    West: [
      'Rajajinagar',
      'Malleshwaram',
      'Nagarbhavi',
      'Vijayanagar',
      'Banashankari',
      'Kengeri',
      'Uttarahalli',
      'Mysore Road',
      'Peenya',
      'Yeshwanthpur',
    ],
    Central: [
      'MG Road',
      'Brigade Road',
      'Shivajinagar',
      'Frazer Town',
      'Vasanth Nagar',
      'Cunningham Road',
      'Richmond Town',
      'Lavelle Road',
      'Residency Road',
      'UB City',
    ],
    Nearby: [
      'Mysuru',
      'Mangaluru',
      'Hubli',
      'Dharwad',
      'Tumkur',
      'Kolar',
      'Ramanagara',
      'Hassan',
      'Mandya',
      'Shivamogga',
      'Belagavi',
      'Davanagere',
    ],
  },
  Delhi: {
    North: [
      'Rohini',
      'Pitampura',
      'Shalimar Bagh',
      'Ashok Vihar',
      'Model Town',
      'GTB Nagar',
      'Mukherjee Nagar',
      'Civil Lines',
      'Burari',
      'Narela',
    ],
    South: [
      'Saket',
      'Malviya Nagar',
      'Greater Kailash',
      'Hauz Khas',
      'Vasant Kunj',
      'Vasant Vihar',
      'Lajpat Nagar',
      'South Extension',
      'Kalkaji',
      'Okhla',
    ],
    East: [
      'Mayur Vihar',
      'Laxmi Nagar',
      'Preet Vihar',
      'Patparganj',
      'Shahdara',
      'Vivek Vihar',
      'Dilshad Garden',
      'Geeta Colony',
      'Krishna Nagar',
    ],
    West: [
      'Dwarka',
      'Janakpuri',
      'Uttam Nagar',
      'Vikaspuri',
      'Palam',
      'Tilak Nagar',
      'Punjabi Bagh',
      'Rajouri Garden',
      'Paschim Vihar',
    ],
    Central: [
      'Connaught Place',
      'Karol Bagh',
      'Paharganj',
      'Daryaganj',
      'Chandni Chowk',
      'Nehru Place',
      'Khan Market',
      'Lodhi Road',
      'New Friends Colony',
    ],
    Nearby: [
      'Ghaziabad',
      'Meerut',
      'Faridabad',
      'Sonipat',
      'Panipat',
      'Rohtak',
      'Baghpat',
      'Hapur',
      'Bulandshahr',
      'Alwar',
      'Bhiwadi',
    ],
  },
  Noida: {
    North: [
      'Sector 62',
      'Sector 63',
      'Sector 65',
      'Sector 67',
      'Sector 68',
      'Sector 71',
      'Sector 72',
      'Noida Phase 2',
    ],
    South: [
      'Sector 137',
      'Sector 143',
      'Sector 150',
      'Sector 151',
      'Sector 168',
      'Greater Noida West',
      'Pari Chowk',
      'Sector 100',
    ],
    East: [
      'Indirapuram',
      'Vaishali',
      'Vasundhara',
      'Crossing Republik',
      'Raj Nagar Extension',
      'Kaushambi',
      'Sahibabad',
    ],
    West: [
      'Sector 18',
      'Sector 29',
      'Sector 38',
      'Sector 39',
      'Sector 44',
      'Sector 51',
      'Sector 52',
      'Sector 61',
    ],
    Central: [
      'Sector 15',
      'Sector 16',
      'Sector 27',
      'Sector 50',
      'City Centre',
      'Sector 76',
      'Sector 93',
      'Sector 104',
    ],
    Nearby: [
      'Ghaziabad',
      'Greater Noida',
      'Dadri',
      'Hapur',
      'Bulandshahr',
      'Modinagar',
      'Muradnagar',
      'Pilkhuwa',
    ],
  },
  Gurugram: {
    North: [
      'Udyog Vihar',
      'Sector 14',
      'Sector 17',
      'Sector 44',
      'Palam Vihar',
      'Dundahera',
      'Sector 4',
      'Sector 5',
    ],
    South: [
      'Sohna Road',
      'Sector 65',
      'Sector 67',
      'Sector 82',
      'Sector 84',
      'Golf Course Ext Road',
      'Sector 86',
      'Sector 102',
    ],
    East: [
      'Sector 55',
      'Sector 56',
      'Sector 57',
      'Wazirabad',
      'Chakkarpur',
      'Malibu Towne',
      'Sector 46',
      'Sector 47',
    ],
    West: [
      'Manesar',
      'Sector 90',
      'Sector 92',
      'Sector 95',
      'Pataudi Road',
      'Farukh Nagar',
      'Sector 37C',
      'Sector 99',
    ],
    Central: [
      'Cyber City',
      'MG Road',
      'Sector 29',
      'Sushant Lok',
      'DLF Phase 1',
      'Golf Course Road',
      'DLF Phase 2',
      'Arjun Marg',
      'DLF Phase 3',
      'DLF Phase 4',
    ],
    Nearby: [
      'Faridabad',
      'Rewari',
      'Bhiwadi',
      'Dharuhera',
      'Bawal',
      'Nuh',
      'Palwal',
      'Ballabhgarh',
    ],
  },
  Gurgaon: {
    North: [
      'Udyog Vihar',
      'Sector 14',
      'Sector 17',
      'Sector 44',
      'Palam Vihar',
      'Dundahera',
      'Sector 4',
      'Sector 5',
    ],
    South: [
      'Sohna Road',
      'Sector 65',
      'Sector 67',
      'Sector 82',
      'Sector 84',
      'Golf Course Ext Road',
      'Sector 86',
      'Sector 102',
    ],
    East: [
      'Sector 55',
      'Sector 56',
      'Sector 57',
      'Wazirabad',
      'Chakkarpur',
      'Malibu Towne',
      'Sector 46',
      'Sector 47',
    ],
    West: [
      'Manesar',
      'Sector 90',
      'Sector 92',
      'Sector 95',
      'Pataudi Road',
      'Farukh Nagar',
      'Sector 37C',
      'Sector 99',
    ],
    Central: [
      'Cyber City',
      'MG Road',
      'Sector 29',
      'Sushant Lok',
      'DLF Phase 1',
      'Golf Course Road',
      'DLF Phase 2',
      'Arjun Marg',
      'DLF Phase 3',
      'DLF Phase 4',
    ],
    Nearby: [
      'Faridabad',
      'Rewari',
      'Bhiwadi',
      'Dharuhera',
      'Bawal',
      'Nuh',
      'Palwal',
      'Ballabhgarh',
    ],
  },
  Mumbai: {
    North: [
      'Borivali',
      'Kandivali',
      'Malad',
      'Goregaon',
      'Dahisar',
      'Mira Road',
      'Bhayander',
    ],
    South: [
      'Colaba',
      'Nariman Point',
      'Worli',
      'Dadar',
      'Prabhadevi',
      'Mahim',
      'Matunga',
      'Sion',
    ],
    East: [
      'Andheri East',
      'Powai',
      'Kurla',
      'Ghatkopar',
      'Vikhroli',
      'Bhandup',
      'Mulund',
      'Chembur',
    ],
    West: [
      'Andheri West',
      'Bandra',
      'Juhu',
      'Versova',
      'Jogeshwari West',
      'Santacruz West',
      'Vile Parle West',
    ],
    Central: [
      'Lower Parel',
      'Parel',
      'Elphinstone',
      'Lalbaug',
      'Mahalaxmi',
      'Grant Road',
      'Tardeo',
      'Byculla',
    ],
    Nearby: [
      'Pune',
      'Nashik',
      'Aurangabad',
      'Kolhapur',
      'Solapur',
      'Nagpur',
      'Amravati',
      'Ahmednagar',
      'Satara',
      'Ratnagiri',
      'Alibag',
      'Lonavala',
    ],
  },
  Chennai: {
    North: [
      'Anna Nagar',
      'Arumbakkam',
      'Koyambedu',
      'Mogappair',
      'Ambattur',
      'Avadi',
      'Padi',
      'Kolathur',
    ],
    South: [
      'Adyar',
      'Velachery',
      'Besant Nagar',
      'Thiruvanmiyur',
      'OMR',
      'Sholinganallur',
      'Perungudi',
      'Pallikaranai',
    ],
    East: [
      'Mylapore',
      'Royapettah',
      'Triplicane',
      'Thiruvallikeni',
      'Foreshore Estate',
      'Kasimedu',
      'Tondiarpet',
    ],
    West: [
      'Porur',
      'Ramapuram',
      'Valasaravakkam',
      'Virugambakkam',
      'Chromepet',
      'Tambaram',
      'Pallavaram',
      'Guindy',
    ],
    Central: [
      'T Nagar',
      'Nungambakkam',
      'Egmore',
      'Kilpauk',
      'Anna Salai',
      'Kodambakkam',
      'Chetpet',
      'Teynampet',
    ],
    Nearby: [
      'Coimbatore',
      'Madurai',
      'Salem',
      'Tiruchirappalli',
      'Tirunelveli',
      'Vellore',
      'Erode',
      'Tiruppur',
      'Kanchipuram',
      'Chengalpattu',
      'Pondicherry',
    ],
  },
  Pune: {
    North: [
      'Pimpri',
      'Chinchwad',
      'Bhosari',
      'Dehu Road',
      'Alandi',
      'Chakan',
      'Moshi',
      'Kalewadi',
    ],
    South: [
      'Kothrud',
      'Karve Nagar',
      'Warje',
      'Katraj',
      'Kondhwa',
      'NIBM Road',
      'Sinhagad Road',
      'Bibwewadi',
    ],
    East: [
      'Viman Nagar',
      'Kalyani Nagar',
      'Wadgaon Sheri',
      'Kharadi',
      'Hadapsar',
      'Magarpatta',
      'Wagholi',
      'Mundhwa',
    ],
    West: [
      'Hinjewadi',
      'Baner',
      'Aundh',
      'Wakad',
      'Pimple Saudagar',
      'Pimple Nilakh',
      'Balewadi',
      'Sus',
    ],
    Central: [
      'Koregaon Park',
      'Camp',
      'Deccan',
      'Shivajinagar',
      'FC Road',
      'JM Road',
      'Pune Station',
      'Sadashiv Peth',
    ],
    Nearby: [
      'Nashik',
      'Kolhapur',
      'Satara',
      'Sangli',
      'Solapur',
      'Ahmednagar',
      'Lonavala',
      'Mahabaleshwar',
      'Baramati',
      'Talegaon',
    ],
  },
  Kolkata: {
    North: [
      'Ultadanga',
      'Dum Dum',
      'Sinthee',
      'Baranagar',
      'Kamarhati',
      'Shyambazar',
      'Belgachia',
      'Dunlop',
    ],
    South: [
      'Ballygunge',
      'Gariahat',
      'Jadavpur',
      'Tollygunge',
      'Behala',
      'Garia',
      'Narendrapur',
      'Santoshpur',
    ],
    East: [
      'Salt Lake',
      'New Town',
      'Rajarhat',
      'Action Area',
      'VIP Road',
      'Beliaghata',
      'Phoolbagan',
      'EM Bypass',
    ],
    West: [
      'Howrah',
      'Shibpur',
      'Liluah',
      'Santragachi',
      'Bally',
      'Salkia',
      'Ramrajatala',
    ],
    Central: [
      'Park Street',
      'Camac Street',
      'Esplanade',
      'Dalhousie',
      'College Street',
      'Elgin Road',
      'Theatre Road',
      'Chowringhee',
    ],
    Nearby: [
      'Durgapur',
      'Asansol',
      'Siliguri',
      'Kharagpur',
      'Haldia',
      'Burdwan',
      'Krishnanagar',
      'Kalyani',
      'Barasat',
      'Bankura',
    ],
  },
  Ahmedabad: {
    North: [
      'Chandkheda',
      'Motera',
      'Sabarmati',
      'Gota',
      'Ranip',
      'Nava Vadaj',
      'Kadi',
      'Kalol',
      'Adalaj',
    ],
    South: [
      'Maninagar',
      'Isanpur',
      'Vatva',
      'Odhav',
      'Nikol',
      'Amraiwadi',
      'Ramol',
      'Vinzol',
      'Narol',
    ],
    East: [
      'Vastral',
      'Tragad',
      'Kathwada',
      'Hathijan',
      'Khokhra',
      'Bapunagar',
      'Naroda',
      'Saijpur',
      'CTM',
    ],
    West: [
      'Navrangpura',
      'Satellite',
      'Bodakdev',
      'Vastrapur',
      'Prahlad Nagar',
      'Jodhpur',
      'Thaltej',
      'SG Highway',
      'Bopal',
      'South Bopal',
      'Shela',
      'Ambli',
    ],
    Central: [
      'CG Road',
      'Ashram Road',
      'Paldi',
      'Naranpura',
      'Memnagar',
      'Gurukul',
      'Ellis Bridge',
      'Usmanpura',
      'Sarkhej',
      'Law Garden',
    ],
    Nearby: [
      'Gandhinagar',
      'Anand',
      'Nadiad',
      'Mehsana',
      'Vadodara',
      'Surat',
      'Rajkot',
      'Bhavnagar',
      'Surendranagar',
      'Morbi',
    ],
  },
  Jaipur: {
    North: [
      'Vidyadhar Nagar',
      'Murlipura',
      'Jhotwara',
      'Shastri Nagar',
      'Sikar Road',
      'Nirman Nagar',
      'Kardhani',
      'Sodala',
    ],
    South: [
      'Jagatpura',
      'Sitapura',
      'Sanganer',
      'Mahesh Nagar',
      'Malviya Nagar',
      'Pratap Nagar',
      'Govindpura',
      'Durgapura',
    ],
    East: [
      'Hasanpura',
      'Civil Lines',
      'Raja Park',
      'Bapu Nagar',
      'Lalkothi',
      'Gandhi Nagar',
      'Ramganj',
      'Agra Road',
      'Chomu Road',
    ],
    West: [
      'Vaishali Nagar',
      'Mansarovar',
      'Shyam Nagar',
      'Chitrakoot',
      'Patrakar Colony',
      'Pratap Nagar West',
      'Sanjay Nagar',
      'Sector 4',
    ],
    Central: [
      'C-Scheme',
      'Tonk Road',
      'MI Road',
      'Sansar Chandra Road',
      'Ashok Marg',
      'Pink City',
      'Bani Park',
      'Sindhi Camp',
      'Ajmeri Gate',
    ],
    Nearby: [
      'Ajmer',
      'Alwar',
      'Bharatpur',
      'Sikar',
      'Dausa',
      'Tonk',
      'Churu',
      'Jhunjhunu',
      'Nagaur',
      'Kishangarh',
    ],
  },
  Kochi: {
    North: [
      'Angamaly',
      'Aluva',
      'Kalady',
      'Perumbavoor',
      'North Paravur',
      'Paravur',
      'Alangad',
      'Manjapra',
    ],
    South: [
      'Maradu',
      'Ponnurunni',
      'Thrippunithura',
      'Tripunithura',
      'Mulanthuruthy',
      'Piravom',
      'Kunnathunad',
    ],
    East: [
      'Kakkanad',
      'Infopark',
      'Kalamassery',
      'Eloor',
      'Binanipuram',
      'Alwaye East',
      'Muvattupuzha',
      'Kothamangalam',
    ],
    West: [
      'Fort Kochi',
      'Mattancherry',
      'Vypeen',
      'Mulavukad',
      'Cherai',
      'Njarakkal',
      'Kumbalangi',
      'Palluruthy',
    ],
    Central: [
      'MG Road',
      'Marine Drive',
      'Ernakulam',
      'Kaloor',
      'Kadavanthara',
      'Palarivattom',
      'Panampilly Nagar',
      'Edappally',
      'Vyttila',
      'Thevara',
    ],
    Nearby: [
      'Thrissur',
      'Alappuzha',
      'Idukki',
      'Kothamangalam',
      'Munnar',
      'Periyar',
      'Kottayam',
      'Palakkad',
      'Chalakudy',
    ],
  },
  Visakhapatnam: {
    North: [
      'Simhachalam',
      'Pendurthi',
      'Kommadi',
      'Pedagantyada',
      'Bheemunipatnam',
      'Bheemili',
      'Nakkapalle',
      'Anakapalle',
    ],
    South: [
      'Gajuwaka',
      'Marripalem',
      'Vizag Port',
      'Bheemunipatnam South',
      'Narava',
      'Achutapuram',
      'Sabbavaram',
    ],
    East: [
      'Rushikonda',
      'Madhurawada',
      'Beach Road',
      'Tenneti Park',
      'RK Beach',
      "Lawson's Bay",
      'Ramakrishna Beach',
    ],
    West: [
      'Ukkunagaram',
      'Steel Plant',
      'Kurmannapalem',
      'Malkapuram',
      'Kancharapalem',
      'Gopalapatnam',
      'Tagarapuvalasa',
    ],
    Central: [
      'Dwaraka Nagar',
      'Siripuram',
      'MVP Colony',
      'Akkayyapalem',
      'Jagadamba',
      'Ram Nagar',
      'Suryabagh',
      'Seethammadhara',
      'Asilmetta',
      'Dabagardens',
    ],
    Nearby: [
      'Rajahmundry',
      'Kakinada',
      'Eluru',
      'Bhimavaram',
      'Narsapur',
      'Tanuku',
      'Palasa',
      'Srikakulam',
      'Vizianagaram',
    ],
  },
  Lucknow: {
    North: [
      'Chinhat',
      'Transport Nagar',
      'Sitapur Road',
      'Faizabad Road',
      'Hardoi Road',
      'Sarojini Nagar',
      'Kursi Road North',
      'Telibagh North',
    ],
    South: [
      'Alambagh',
      'Sushant Golf City',
      'Sultanpur Road',
      'Shaheed Path',
      'Rajajipuram',
      'Kanpur Road',
      'Mahanagar South',
      'Jankipuram South',
    ],
    East: [
      'Gomti Nagar',
      'Gomti Nagar Ext',
      'Vrindavan Yojna',
      'Indira Nagar',
      'Viram Khand',
      'Sector 14',
      'Jankipuram Ext',
      'Patrakarpuram',
    ],
    West: [
      'Aliganj',
      'Jankipuram',
      'Nishatganj',
      'Sector 2',
      'Vikas Nagar',
      'Rajajipuram West',
      'Kalyanpur',
      'Naubasta',
    ],
    Central: [
      'Hazratganj',
      'Chowk',
      'Aminabad',
      'Mahanagar',
      'Nakhas',
      'Naka Hindola',
      'Husainabad',
      'Kaiserbagh',
      'Lalbagh',
      'Butler Palace',
    ],
    Nearby: [
      'Kanpur',
      'Unnao',
      'Sitapur',
      'Hardoi',
      'Barabanki',
      'Rae Bareli',
      'Faizabad',
      'Sultanpur',
      'Gonda',
      'Lakhimpur',
    ],
  },
  // Maharashtra (tier-2)
  Nagpur: {
    North: [
      'Kamptee',
      'Hingna',
      'Butibori',
      'Amravati Road',
      'Bhandara Road',
      'Koradi',
      'Kalmeshwar',
    ],
    South: [
      'Wardha Road',
      'Wadi',
      'Khapri',
      'Besa',
      'Manish Nagar',
      'Untkhana',
      'Sakkardara',
    ],
    East: [
      'Ambazari',
      'Dharampeth',
      'Ramdaspeth',
      'Bajaj Nagar',
      'Pratap Nagar',
      'Shankar Nagar',
    ],
    West: [
      'Gittikhadan',
      'Nari Road',
      'Wanjari Nagar',
      'Kalamna',
      'Mahal West',
      'Gondia Road',
    ],
    Central: [
      'Sitabuldi',
      'Mahal',
      'Itwari',
      'Sadar',
      'Gandhibagh',
      'CP Club',
      'Kingsway',
      'Residency',
    ],
    Nearby: [
      'Amravati',
      'Wardha',
      'Bhandara',
      'Yavatmal',
      'Chandrapur',
      'Gondia',
      'Washim',
      'Akola',
    ],
  },
  Amravati: {
    North: ['Rajapeth', 'Shivaji Nagar', 'Badnera', 'Morshi Road', 'Paratwada Road'],
    South: ['Nazneen', 'Rukhmini Nagar', 'Yashodhara Nagar', 'Nandanvan'],
    East: [
      'Irwin Square',
      'Fawwara Chowk',
      'Jaistambh Chowk',
      'Cotton Market',
      'Anjangaon Road',
    ],
    West: ['Vaishali Nagar', 'Tapadia Nagar', 'Karan Nagar', 'Gulmohar Nagar'],
    Central: ['Rajkamal Chowk', 'Kalyani Road', 'Bhatkuli Road', 'Camp Area', 'Panchasheel'],
    Nearby: ['Akola', 'Washim', 'Yavatmal', 'Wardha', 'Nagpur', 'Buldhana', 'Hingoli'],
  },
  Kolhapur: {
    North: ['Shiroli', 'Gokul Shirgaon', 'Karvir', 'Kasaba Bawda', 'Ujlaiwadi'],
    South: ['Jaysingpur', 'Ichalkaranji', 'Rukadi', 'Shirol'],
    East: ['Rankala', 'Tarabai Park', 'Shivaji Park', 'Rajarampuri', 'Shahu Mill Area'],
    West: ['Panhala', 'Kagal', 'Hatkanangale', 'Gadmudshingi'],
    Central: [
      'Mahadwar Road',
      'Station Road',
      'Laxmipuri',
      'Mangalwar Peth',
      'New Shahupuri',
    ],
    Nearby: ['Sangli', 'Satara', 'Belgaum', 'Ratnagiri', 'Solapur', 'Miraj', 'Kupwad'],
  },
  Solapur: {
    North: ['Akkalkot Road', 'Mangalwar Peth', 'Hutatma Chowk', 'Kegaon'],
    South: ['Hotgi Road', 'Bijapur Road', 'Barshi Road', 'Bhosari'],
    East: ['Pune Road', 'Railway Station Area', 'Kambar Colony', 'Model Colony'],
    West: ['Vijapur Road', 'Hipparga', 'Mohol', 'Pandharpur Road'],
    Central: [
      'Datta Chowk',
      'Murarji Peth',
      'Shivaji Nagar',
      'Laxmi Chowk',
      'Budhwar Peth',
    ],
    Nearby: ['Bijapur', 'Osmanabad', 'Latur', 'Sangli', 'Pandharpur', 'Barshi', 'Akkalkot'],
  },
  // Telangana
  Warangal: {
    North: ['Hanamkonda', 'Kazipet', 'Shayampet', 'Geesugonda', 'Thorrur'],
    South: ['Narsampet', 'Mahabubabad', 'Parkal', 'Bhupalpally'],
    East: ['Mulugu', 'Eturnagaram', 'Jangaon', 'Palakurthi'],
    West: ['Nallabelly', 'Sangem', 'Ghanpur', 'Station Ghanpur'],
    Central: [
      'Subedari',
      'Nakkalagutta',
      'Lashkar Bazar',
      'Balasamudram',
      'Hunter Road',
      'Deshaipet',
    ],
    Nearby: ['Karimnagar', 'Khammam', 'Nalgonda', 'Siddipet', 'Suryapet', 'Bhadrachalam'],
  },
  Karimnagar: {
    North: ['Jagtial', 'Peddapalli', 'Ramagundam', 'Godavarikhani', 'Manthani'],
    South: ['Huzurabad', 'Veenavanka', 'Choppadandi', 'Gambhiraopet'],
    East: ['Sultanabad', 'Husnabad', 'Sircilla', 'Konaraopet'],
    West: ['Metpally', 'Yellareddipet', 'Dharmapuri', 'Manakondur'],
    Central: [
      'Karimnagar City',
      'Mukarampura',
      'Ambedkar Nagar',
      'Godavari Colony',
      'Jyothi Nagar',
    ],
    Nearby: ['Warangal', 'Nizamabad', 'Peddapalli', 'Jagtial', 'Siddipet'],
  },
  // Andhra Pradesh
  Vijayawada: {
    North: [
      'Auto Nagar',
      'Patamata',
      'Bhavanipuram',
      'Prasadampadu',
      'Ramavarappadu',
    ],
    South: [
      'Ibrahimpatnam',
      'Krishna Lanka',
      'Kondapalli',
      'Penamaluru',
      'Gannavaram',
    ],
    East: ['Jakkampudi', 'Nidamanuru', 'Kankipadu', 'Penamaluru East'],
    West: ['Nunna', 'Gollapudi', 'Gudivada Road', 'Tiruvuru'],
    Central: [
      'MG Road',
      'One Town',
      'Bandar Road',
      'Besant Road',
      'Governorpet',
      'Suryaraopet',
      'Eluru Road',
    ],
    Nearby: [
      'Guntur',
      'Eluru',
      'Machilipatnam',
      'Tenali',
      'Amaravati',
      'Narasaraopet',
      'Nuzvid',
    ],
  },
  Guntur: {
    North: ['Brodipet', 'Arundelpet', 'Naaz Centre', 'Kothapet', 'Gorantla'],
    South: [
      'Amaravati Road',
      'Tadikonda',
      'Mangalagiri',
      'Pedakakani',
      'Nallapadu',
    ],
    East: ['Pattabhipuram', 'Vidya Nagar', 'Santhinagar', 'Nallacheruvu'],
    West: ['Prathipadu', 'Sattenapalle', 'Narasaraopet Road', 'Phirangipuram'],
    Central: [
      'Brodipet',
      'Lakshmipuram',
      'Arundelpet',
      'AT Agraharam',
      'Old Town',
      'Collectorate',
    ],
    Nearby: [
      'Vijayawada',
      'Tenali',
      'Bapatla',
      'Ongole',
      'Narasaraopet',
      'Amaravati',
      'Mangalagiri',
    ],
  },
  Tirupati: {
    North: ['Renigunta', 'Chandragiri', 'Srikalahasti', 'Puttur', 'Pakala'],
    South: ['Tiruchanur', 'Alipiri', 'Kapila Theertham', 'Padmavathi Puram'],
    East: ['Yerpedu', 'Sullurpeta', 'Naidupeta', 'Venkatagiri'],
    West: ['Chittoor', 'Punganur', 'Madanapalle', 'Palamaner'],
    Central: [
      'Tilak Road',
      'Gandhi Road',
      'Leela Mahal Road',
      'Balaji Colony',
      'SR Nagar',
      'Leelamahal Jn',
    ],
    Nearby: [
      'Chittoor',
      'Chennai',
      'Vellore',
      'Nellore',
      'Kurnool',
      'Kadapa',
      'Srikalahasti',
    ],
  },
  // Tamil Nadu
  Coimbatore: {
    North: [
      'Saravanampatti',
      'Ganapathy',
      'Kalapatti',
      'Singanallur',
      'Perur',
      'Vellalore',
    ],
    South: [
      'Sowripalayam',
      'Kuniyamuthur',
      'Kovaipudur',
      'Thondamuthur',
      'Madukkarai',
    ],
    East: [
      'RS Puram',
      'Uppilipalayam',
      'Ondipudur',
      'Sulur',
      'Peelamedu',
      'Avinashi Road',
    ],
    West: [
      'Gandhipuram',
      'Vadavalli',
      'Seeranaickenpalayam',
      'Kinathukadavu',
      'Pollachi Road',
    ],
    Central: [
      'Town Hall',
      'Oppanakara Street',
      'Big Bazar Street',
      'Sai Baba Colony',
      'Race Course',
    ],
    Nearby: [
      'Tiruppur',
      'Erode',
      'Salem',
      'Ooty',
      'Mettupalayam',
      'Pollachi',
      'Palakkad',
    ],
  },
  Madurai: {
    North: [
      'Kappalur',
      'Melur',
      'Thiruparankundram',
      'Thirumangalam',
      'Vadipatti',
    ],
    South: ['Sholavandan', 'Peraiyur', 'Usilampatti', 'Perungamanallur'],
    East: ['Pasumalai', 'Goripalayam', 'Jaihindpuram', 'Arasaradi', 'Vilangudi'],
    West: [
      'Kalavasal',
      'Iyer Bungalow',
      'Anna Nagar West',
      'KK Nagar West',
      'Kochadai',
    ],
    Central: [
      'Meenakshi Amman',
      'KK Nagar',
      'Anna Nagar',
      'Simmakkal',
      'Tallakulam',
      'SS Colony',
    ],
    Nearby: [
      'Dindigul',
      'Sivaganga',
      'Virudhunagar',
      'Ramanathapuram',
      'Theni',
      'Kodaikanal',
    ],
  },
  Tiruchirappalli: {
    North: [
      'Ariyamangalam',
      'Srirangam',
      'Thiruverumbur',
      'Navalur Kuttapattu',
    ],
    South: ['Manapparai', 'Thuraiyur', 'Musiri', 'Lalgudi'],
    East: ['Golden Rock', 'Ponmalai', 'Woraiyur', 'Manachanallur'],
    West: ['Thillai Nagar', 'Palakarai', 'Kattur', 'Karur Road'],
    Central: [
      'Big Bazar',
      'Chathiram Bus Stand',
      'Cantonment',
      'Anna Nagar',
      'Melapudur',
    ],
    Nearby: [
      'Karur',
      'Thanjavur',
      'Pudukkottai',
      'Perambalur',
      'Ariyalur',
      'Namakkal',
    ],
  },
  // Karnataka
  Mysuru: {
    North: [
      'Hebbal',
      'Bogadi',
      'N R Mohalla',
      'Jayanagar North',
      'Vijayanagar North',
    ],
    South: [
      'Kuvempunagar',
      'Jayalakshmipuram',
      'Ramakrishnanagar',
      'Hootagalli',
    ],
    East: [
      'Bannimantap',
      'Yadavagiri',
      'Udayagiri',
      'Nazarbad',
      'W Mohalla',
    ],
    West: [
      'Gokulam',
      'Saraswathipuram',
      'Lakshmipuram',
      'Vontikoppal',
      'Mandi Mohalla',
    ],
    Central: [
      'Devaraja Mohalla',
      'Chamaraja Mohalla',
      'MG Road',
      'Ashoka Road',
      'Irwin Road',
    ],
    Nearby: [
      'Mandya',
      'Hassan',
      'Chamrajanagar',
      'Kodagu',
      'Chikkamagaluru',
      'Tumkur',
      'Hunsur',
    ],
  },
  // Uttar Pradesh
  Agra: {
    North: ['Kamla Nagar', 'Sikandra', 'Artoni', 'Dayalbagh', 'Hariparvat'],
    South: [
      'Fatehabad Road',
      'Shamshabad',
      'Khandari',
      'Bodla',
      'Balkeshwar',
    ],
    East: [
      'Taj Ganj',
      'Mantola',
      'Belanganj',
      'Pratapnagar',
      'Nai ki Mandi',
    ],
    West: [
      'Nunhai',
      'Shastripuram',
      'Sadar Bazar',
      'Rambagh',
      'Sanjay Place',
    ],
    Central: [
      'Sadar',
      'MG Road',
      'Subhash Bazar',
      'Hathras Road',
      'Raja Mandi',
      'Tedi Bagiya',
    ],
    Nearby: [
      'Mathura',
      'Firozabad',
      'Etawah',
      'Mainpuri',
      'Hathras',
      'Aligarh',
      'Bharatpur',
    ],
  },
  Varanasi: {
    North: ['Sarnath', 'Shivpur', 'Pahadia', 'Birdopur', 'Mughalsarai'],
    South: ['Lanka', 'BHU Campus', 'Assi', 'Nagwa', 'Shivala', 'Ramnagar'],
    West: [
      'Bhelupur',
      'Manduadih',
      'Orderly Bazar',
      'Jaitpura',
      'Harahua',
    ],
    East: [
      'Sigra',
      'Mahmoorganj',
      'Pandeypur',
      'Varanasi Cantt',
      'Maldahiya',
    ],
    Central: [
      'Dashashwamedh',
      'Godaulia',
      'Chowk',
      'Vishwanath Gali',
      'Maidagin',
      'Luxa Road',
    ],
    Nearby: [
      'Prayagraj',
      'Mirzapur',
      'Jaunpur',
      'Ghazipur',
      'Chandauli',
      'Bhadohi',
      'Azamgarh',
    ],
  },
  Kanpur: {
    North: ['Rawatpur', 'Kalyanpur', 'Barra', 'Govind Nagar', 'Sarsaul'],
    South: ['Kidwai Nagar', 'Armapur', 'Panki', 'Jajmau', 'Chakeri'],
    East: [
      'Civil Lines',
      'Mall Road',
      'MG Road',
      'Meston Road',
      'Parade Ground',
    ],
    West: [
      'Harsh Nagar',
      'Shyam Nagar',
      'Vijay Nagar',
      'Baulia',
      'Bithoor Road',
    ],
    Central: [
      'The Mall',
      'Tilak Nagar',
      'Naveen Market',
      'Juhi',
      'Fazalganj',
      'Parade Crossing',
    ],
    Nearby: [
      'Lucknow',
      'Unnao',
      'Fatehpur',
      'Hamirpur',
      'Banda',
      'Orai',
      'Etawah',
    ],
  },
  Prayagraj: {
    North: ['Phaphamau', 'Naini', 'Jhunsi', 'Meja Road', 'Karchana'],
    South: [
      'Civil Lines South',
      'Rajapur',
      'Shankar Vihar',
      'Daraganj South',
    ],
    East: [
      'Baghambari',
      'Lukerganj',
      'Kareli',
      'Salori',
      'Colonelganj',
    ],
    West: ['Alopi Bagh', 'Daraganj', 'Rajapur West', 'Bharadwaj Puram'],
    Central: [
      'Civil Lines',
      'Ashok Nagar',
      'Allahpur',
      'Rambagh',
      'Tagore Town',
      'Mumfordganj',
    ],
    Nearby: [
      'Varanasi',
      'Lucknow',
      'Kanpur',
      'Mirzapur',
      'Kaushambi',
      'Fatehpur',
      'Raebareli',
    ],
  },
  Meerut: {
    North: ['Mawana Road', 'Hapur Road', 'Begumbagh', 'Garh Road'],
    South: ['Shastri Nagar', 'Bachcha Park', 'Nauchandi', 'Bhaisali'],
    East: ['Pallavpuram', 'Partapur', 'Modipuram', 'Delhi Road East'],
    West: ['Kanker Khera', 'Lisari Gate', 'Saket', 'Shatabdi Nagar'],
    Central: [
      'Sadar Bazar',
      'Abu Lane',
      'Ghanta Ghar',
      'Surajkund Road',
      'Brahmpuri',
    ],
    Nearby: [
      'Ghaziabad',
      'Bulandshahr',
      'Muzaffarnagar',
      'Saharanpur',
      'Moradabad',
      'Hapur',
    ],
  },
  // Rajasthan
  Ajmer: {
    North: [
      'Pushkar Road',
      'Makhupura',
      'Nasirabad Road',
      'Beawar Road North',
    ],
    South: ['Topdara', 'Nasirabad', 'Beawar', 'Kekri Road'],
    East: [
      'Anasagar',
      'Vaishali Nagar East',
      'Ramganj',
      'Dargah Bazaar',
    ],
    West: ['Madar', 'Foysagar', 'Kesarganj', 'Topdara West'],
    Central: [
      'Station Road',
      'Naya Bazar',
      'Agra Gate',
      'Clock Tower',
      'Kutchery Road',
    ],
    Nearby: [
      'Jaipur',
      'Pushkar',
      'Kishangarh',
      'Beawar',
      'Bhilwara',
      'Tonk',
      'Nagaur',
    ],
  },
  // Gujarat
  Surat: {
    North: ['Sarthana', 'Katargam', 'Kamrej', 'Kim', 'Sachin'],
    South: ['Udhna', 'Limbayat', 'Varachha', 'Dindoli', 'Amroli'],
    East: ['Adajan', 'Pal', 'Bhatar', 'Jahangirpura', 'Mota Varachha'],
    West: ['Althan', 'Vesu', 'Piplod', 'Punagam', 'Dumas Road'],
    Central: [
      'Nanpura',
      'Ghod Dod Road',
      'Athwagate',
      'Ring Road',
      'Majura Gate',
    ],
    Nearby: [
      'Bharuch',
      'Navsari',
      'Valsad',
      'Ankleshwar',
      'Hazira',
      'Bardoli',
    ],
  },
  Vadodara: {
    North: ['Gorwa', 'Nizampura', 'Old Padra Road', 'Harni', 'Ranoli'],
    South: ['Waghodia Road', 'Vadsar', 'Savli', 'Karjan'],
    East: ['Gotri', 'Akota', 'Fatehgunj', 'Manjalpur', 'Tarsali'],
    West: ['Makarpura', 'GIDC', 'Padra', 'Atladara', 'Chhani'],
    Central: [
      'Alkapuri',
      'Race Course',
      'MG Road',
      'Sayajigunj',
      'Dandia Bazar',
      'Raopura',
    ],
    Nearby: [
      'Anand',
      'Nadiad',
      'Bharuch',
      'Surat',
      'Dahod',
      'Godhra',
      'Halol',
    ],
  },
  // Punjab
  Amritsar: {
    North: [
      'Majitha Road',
      'Bhagtanwala',
      'Chheharta',
      'Ramdas',
      'Attari',
    ],
    South: [
      'Sultanwind Road',
      'Verka',
      'Fatehgarh Churian Road',
      'Tarn Taran Road',
    ],
    East: [
      'Ranjit Avenue',
      'Green Avenue',
      'Lawrence Road',
      'Cantonment',
      'Mall Road',
    ],
    West: ['GT Road West', 'Putligarh', 'Islamabad', 'Batala Road'],
    Central: [
      'Golden Temple',
      'Hall Bazar',
      'Lawrence Road',
      'Cooper Road',
      'Queens Road',
    ],
    Nearby: [
      'Jalandhar',
      'Ludhiana',
      'Pathankot',
      'Gurdaspur',
      'Tarn Taran',
      'Batala',
    ],
  },
  Ludhiana: {
    North: [
      'Pakhowal Road',
      'Haibowal',
      'Gurdev Nagar',
      'Dugri',
      'Basti Jodhewal',
    ],
    South: [
      'Samrala Chowk',
      'Dhandari',
      'Giaspura',
      'Sahnewal',
      'Raikot Road',
    ],
    East: [
      'Focal Point',
      'Model Town',
      'BRS Nagar',
      'Sarabha Nagar',
      'Urban Estate',
    ],
    West: ['Jagraon Road', 'Ferozepur Road', 'Sherpur', 'Sherpur Kalan'],
    Central: [
      'Clock Tower',
      'Chaura Bazar',
      'Station Road',
      'Gill Road',
      'Rani Jhansi Road',
    ],
    Nearby: [
      'Jalandhar',
      'Patiala',
      'Amritsar',
      'Phagwara',
      'Moga',
      'Barnala',
      'Sangrur',
    ],
  },
  // Kerala
  Thiruvananthapuram: {
    North: [
      'Kazhakoottam',
      'Technopark',
      'Kazhakkoottam',
      'Attipra',
      'Vattiyoorkavu',
    ],
    South: ['Neyyattinkara', 'Balaramapuram', 'Nemom', 'Parassala'],
    East: ['Peroorkada', 'Mannanthala', 'Poojappura', 'Pappanamcode'],
    West: ['Kovalam', 'Varkala', 'Anchuthengu', 'Attingal'],
    Central: [
      'Palayam',
      'Kowdiar',
      'Kesavadasapuram',
      'Vellayambalam',
      'East Fort',
      'Thampanoor',
    ],
    Nearby: [
      'Kollam',
      'Nagercoil',
      'Kanyakumari',
      'Attingal',
      'Neyyattinkara',
      'Varkala',
    ],
  },
  Kozhikode: {
    North: [
      'Feroke',
      'Ramanattukara',
      'Beypore',
      'Elathur',
      'Koyilandy',
    ],
    South: ['Perambra', 'Koduvally', 'Thiruvambady', 'Balussery'],
    East: ['Mavoor', 'Mukkam', 'Kunnamangalam', 'Kuttiyadi'],
    West: ['Kappad', 'Quilandy', 'Vadakara', 'Koyilandy West'],
    Central: [
      'SM Street',
      'Palayam',
      'Eranhipalam',
      'Malabar',
      'Kallayi',
      'Bank Road',
    ],
    Nearby: [
      'Kannur',
      'Malappuram',
      'Wayanad',
      'Mahe',
      'Thalassery',
      'Vadakara',
    ],
  },
};

export const PREF_CITIES = [
  'Anywhere',
  // A
  'Agartala',
  'Agra',
  'Ahmedabad',
  'Aizawl',
  'Ajmer',
  'Akola',
  'Aligarh',
  'Allahabad',
  'Alwar',
  'Ambala',
  'Amravati',
  'Amritsar',
  'Anand',
  'Aurangabad',
  // B
  'Bareilly',
  'Belagavi',
  'Bengaluru',
  'Bhavnagar',
  'Bhopal',
  'Bhubaneswar',
  'Bhilai',
  'Bikaner',
  'Bokaro',
  'Bhubaneswar',
  // C
  'Chandigarh',
  'Chennai',
  'Coimbatore',
  'Cuttack',
  // D
  'Daman',
  'Davangere',
  'Dehradun',
  'Delhi',
  'Dhanbad',
  'Durgapur',
  'Dispur',
  // E
  'Erode',
  // F
  'Faridabad',
  // G
  'Gandhinagar',
  'Gangtok',
  'Ghaziabad',
  'Guntur',
  'Gurugram',
  'Guwahati',
  'Gwalior',
  // H
  'Hisar',
  'Hubballi',
  'Hyderabad',
  // I
  'Imphal',
  'Indore',
  'Itanagar',
  // J
  'Jabalpur',
  'Jaipur',
  'Jalandhar',
  'Jamnagar',
  'Jammu',
  'Jamshedpur',
  'Jodhpur',
  // K
  'Kakinada',
  'Kanpur',
  'Karimnagar',
  'Kavaratti',
  'Kochi',
  'Kohima',
  'Kolhapur',
  'Kolkata',
  'Kota',
  'Kozhikode',
  'Kurnool',
  // L
  'Lucknow',
  'Ludhiana',
  // M
  'Madurai',
  'Mangaluru',
  'Meerut',
  'Mumbai',
  'Mysuru',
  // N
  'Nagpur',
  'Nashik',
  'Nellore',
  'Noida',
  // P
  'Panaji',
  'Patna',
  'Patiala',
  'Port Blair',
  'Prayagraj',
  'Puducherry',
  'Pune',
  // R
  'Rajahmundry',
  'Raipur',
  'Rajkot',
  'Ranchi',
  'Rohtak',
  'Rourkela',
  // S
  'Salem',
  'Shillong',
  'Shimla',
  'Silvassa',
  'Siliguri',
  'Solapur',
  'Srinagar',
  'Surat',
  // T
  'Thane',
  'Thiruvananthapuram',
  'Thrissur',
  'Tiruchirappalli',
  'Tirunelveli',
  'Tirupati',
  'Tiruppur',
  // U
  'Udaipur',
  'Ujjain',
  // V
  'Vadodara',
  'Varanasi',
  'Vellore',
  'Vijayawada',
  'Visakhapatnam',
  // W
  'Warangal',
];

export const DEFAULT_PREFS = {
  purpose: 'Exploring',
  mood: 'Exploring',
  language: 'Any',
  city: 'Anywhere',
};

export const PURPOSE_DESC = {
  Friends: 'make new friends',
  Casual: 'keep it light',
  Love: 'find love',
  Exploring: 'open to anything',
};

export const MOOD_DESC = {
  Exploring: 'open & exploring',
  Playful: 'banter welcome',
  Hyped: 'full of energy',
  Lonely: 'just want company',
};

export const localitiesForCity = (city) =>
  Object.values(CITY_LOCALITIES[city] || {}).flat();

// Payer-facing moods -> backend mood tags (happy, bored, low, fun). 'Exploring' -> no preference.
const MOOD_TAGS = {
  playful: 'fun',
  hyped: 'happy',
  lonely: 'low',
  happy: 'happy',
  bored: 'bored',
  low: 'low',
  fun: 'fun',
};

export const toMoodTag = (mood) =>
  MOOD_TAGS[(mood || '').toLowerCase()] ?? null;

const PURPOSE_KEYS = {
  friends: 'friends',
  casual: 'casual',
  love: 'love',
  exploring: 'open',
  open: 'open',
  any: 'open',
};

// Everything the payer picked, in the shape the matchmaking:join socket event expects.
export function buildMatchmakingPayload(surface) {
  const p = getStoredPrefs();
  const language = p.language && p.language !== 'Any' ? p.language : null;
  const city = p.city && p.city !== 'Anywhere' ? p.city : null;
  return {
    surface,
    crossLanguage: !language,
    language,
    purpose: PURPOSE_KEYS[(p.purpose || '').toLowerCase()] || 'open',
    mood: toMoodTag(p.mood),
    city,
    localities: city && Array.isArray(p.localities) ? p.localities : [],
  };
}

// Push the stored prefs to a running search. Debounced so a burst of chip taps is one update;
// the server answers with matchmaking:prefs_updated.
let livePrefsTimer = null;
export function pushLivePrefs(surface) {
  clearTimeout(livePrefsTimer);
  livePrefsTimer = setTimeout(() => {
    getSocket()?.emit('matchmaking:update_prefs', buildMatchmakingPayload(surface));
  }, 400);
}

export function getStoredPrefs() {
  try {
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    const p = JSON.parse(localStorage.getItem('matchPrefs')) || {};
    if (p.intent && !p.purpose) {
      p.purpose = p.intent;
      delete p.intent;
    }
    if (Array.isArray(p.purpose)) {
      p.purpose = p.purpose[0] || 'Any';
    }

    // Only fall back to user profile city/language when the user has never explicitly set a pref.
    // If matchPrefs has a city key (including 'Anywhere'), always honour it.
    const userLang = user.language || 'Any';
    const userCity =
      user.city || (user.location || '').split(',')[0].trim() || 'Anywhere';
    const lang =
      'language' in p
        ? p.language
        : PREF_LANGUAGES.includes(userLang)
          ? userLang
          : 'Any';
    const city =
      'city' in p
        ? p.city
        : PREF_CITIES.includes(userCity)
          ? userCity
          : 'Anywhere';

    const out = { ...DEFAULT_PREFS, language: lang, city, ...p };
    if (Array.isArray(out.localities)) {
      const valid = localitiesForCity(out.city);
      out.localities = out.localities.filter((l) => valid.includes(l));
    }
    return out;
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

/*
 * Shared dropdown UI icons
 */
export const IcoGlobe = ({ sz = 14 }) => (
  <svg
    width={sz}
    height={sz}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="12" cy="12" r="10" />
    <line x1="2" y1="12" x2="22" y2="12" />
    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
  </svg>
);

export const IcoPin = ({ sz = 14 }) => (
  <svg
    width={sz}
    height={sz}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
    <circle cx="12" cy="10" r="3" />
  </svg>
);

export const IcoSearch = ({ sz = 13, color = 'currentColor' }) => (
  <svg
    width={sz}
    height={sz}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="11" cy="11" r="8" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </svg>
);

export const IcoCheck = ({ sz = 13 }) => (
  <svg
    width={sz}
    height={sz}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="3"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

export const IcoChevD = ({ sz = 10 }) => (
  <svg
    width={sz}
    height={sz}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <polyline points="6 9 12 15 18 9" />
  </svg>
);

export const IcoChevU = ({ sz = 10 }) => (
  <svg
    width={sz}
    height={sz}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <polyline points="6 15 12 9 18 15" />
  </svg>
);

export const IcoInfo = ({ sz = 13 }) => (
  <svg
    width={sz}
    height={sz}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="12" cy="12" r="10" />
    <line x1="12" y1="8" x2="12" y2="12" />
    <line x1="12" y1="16" x2="12.61" y2="16" />
  </svg>
);

/*
 * PrefsDropPortal: portal dropdown anchored to a ref element
 */
export function PrefsDropPortal({ wrapRef, onClose, children, updateRefProp }) {
  const portalRef = useRef(null);
  const [pos, setPos] = React.useState(null);
  const updateRef = useRef(null);
  const posKeyRef = useRef('');

  useLayoutEffect(() => {
    const update = () => {
      if (!wrapRef.current) return;
      const r = wrapRef.current.getBoundingClientRect();
      const vvHeight = window.visualViewport?.height ?? window.innerHeight;
      const vvOffset = window.visualViewport?.offsetTop ?? 0;
      // Space available in visual viewport above and below the chip row
      const spaceBelow = vvHeight - r.bottom - 16;
      const spaceAbove = r.top - 16;
      const flipUp = spaceBelow < 150 && spaceAbove > spaceBelow;
      const maxH = Math.max(120, flipUp ? spaceAbove : spaceBelow);
      // position: fixed uses layout viewport; add vvOffset to convert from visual coords
      const top = flipUp ? r.top + vvOffset - maxH - 8 : r.bottom + vvOffset + 8;
      const key = `${Math.round(top)},${Math.round(maxH)},${Math.round(r.left)},${Math.round(r.width)}`;
      if (key !== posKeyRef.current) {
        posKeyRef.current = key;
        setPos({ top, left: r.left, width: r.width, maxH });
      }
    };
    updateRef.current = update;
    if (updateRefProp) updateRefProp.current = update;
    // RAF loop: runs every frame while portal is mounted, immune to iOS event timing issues
    let rafId;
    const loop = () => {
      update();
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [wrapRef, updateRefProp]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const onDown = (e) => {
      if (wrapRef.current?.contains(e.target)) return;
      if (portalRef.current?.contains(e.target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [wrapRef, onClose]);

  if (!pos) return null;

  return createPortal(
    <div
      ref={portalRef}
      style={{
        position: 'fixed',
        top: pos.top,
        left: pos.left,
        width: pos.width,
        zIndex: 9999,
        maxHeight: pos.maxH,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {children}
    </div>,
    document.body
  );
}

export const IcoX = ({ sz = 12 }) => (
  <svg width={sz} height={sz} viewBox="0 0 16 16" fill="none">
    <path
      d="M3 3L13 13M13 3L3 13"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

/*
 * PreferencesModal:
 * Every pick is saved immediately through onChange(prefs); closing only closes.
 * Options picked when the sheet opened are marked "Before" so the change is visible.
 */
export function PreferencesModal({
  open,
  prefs,
  onChange,
  onClose,
  darkMode,
  centered = false,
}) {
  const [draft, setDraft] = useState({ ...prefs });
  const [initial, setInitial] = useState({ ...prefs });
  const [openSec, setOpenSec] = useState(null);
  const [searches, setSearches] = useState({
    language: '',
    city: '',
    locality: '',
  });
  const firstFocusRef = useRef(null);

  useEffect(() => {
    if (open) {
      setDraft({ ...prefs });
      setInitial({ ...prefs });
      setOpenSec(null);
      setSearches({ language: '', city: '', locality: '' });
      setTimeout(() => firstFocusRef.current?.focus(), 60);
    }
  }, [open, prefs]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const dm = darkMode;
  const t1 = dm ? '#f1f5f9' : '#0f172a';
  const t2 = dm ? 'rgba(203,213,225,0.72)' : '#526079';
  const bg = dm ? '#0f1520' : '#f4f6f8';
  const card = dm ? '#161e2c' : '#ffffff';
  const surf = dm ? 'rgba(255,255,255,0.05)' : '#f1f4f7';
  const bdr = dm ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.08)';
  const acc = dm ? '#10b981' : '#059669';
  const accL = dm ? 'rgba(16,185,129,0.16)' : 'rgba(5,150,105,0.09)';
  const grad = 'linear-gradient(135deg, #059669, #10b981)';

  const commit = (next) => {
    setDraft(next);
    onChange(next);
  };

  const pick = (key, val) => {
    if (draft[key] === val) return;
    const next = { ...draft, [key]: val };
    // Localities belong to a city; keep only the ones that still exist in the new one.
    if (key === 'city') {
      const valid = localitiesForCity(val);
      next.localities = (Array.isArray(draft.localities) ? draft.localities : []).filter((l) =>
        valid.includes(l)
      );
    }
    commit(next);
    // Picking a real city is almost always followed by narrowing to a locality
    // straight away instead of making that a second, separate tap.
    if (key === 'city') {
      setOpenSec(val !== 'Anywhere' ? 'locality' : null);
      setSearches((s) => ({ ...s, locality: '' }));
    }
  };

  const locsOf = (p) => (Array.isArray(p.localities) ? p.localities : []);

  const toggleLocality = (loc) => {
    const cur = locsOf(draft);
    commit({
      ...draft,
      localities: cur.includes(loc) ? cur.filter((l) => l !== loc) : [...cur, loc],
    });
  };

  const changed =
    ['purpose', 'mood', 'language', 'city'].some((k) => draft[k] !== initial[k]) ||
    locsOf(draft).join('|') !== locsOf(initial).join('|');

  /* Purpose / Mood pill row */
  const PillRow = ({ fieldKey, opts }) => (
    <div
      role="radiogroup"
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${opts.length}, minmax(0, 1fr))`,
        gap: 8,
      }}
    >
      {opts.map(({ value, icon }) => {
        const sel = draft[fieldKey] === value;
        const was = !sel && initial[fieldKey] === value;
        return (
          <button
            key={value}
            role="radio"
            aria-checked={sel}
            aria-description={was ? 'Previously selected' : undefined}
            onClick={() => pick(fieldKey, value)}
            style={{
              position: 'relative',
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 7,
              padding: '12px 4px 11px',
              borderRadius: 16,
              cursor: 'pointer',
              fontFamily: 'inherit',
              background: sel ? grad : surf,
              border: `1.5px ${was ? 'dashed' : 'solid'} ${
                sel ? 'transparent' : was ? acc : bdr
              }`,
              color: sel ? '#fff' : t1,
              fontSize: 12,
              fontWeight: sel ? 700 : 600,
              letterSpacing: '0.005em',
              WebkitTapHighlightColor: 'transparent',
              transition:
                'background 0.15s, border-color 0.15s, box-shadow 0.15s, transform 0.12s',
              transform: sel ? 'translateY(-1px)' : 'none',
              boxShadow: sel ? `0 6px 18px ${acc}4d` : 'none',
            }}
          >
            {was && (
              <span
                style={{
                  position: 'absolute',
                  top: -8,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  padding: '0 6px',
                  borderRadius: 6,
                  background: card,
                  color: acc,
                  fontSize: 9,
                  fontWeight: 800,
                  letterSpacing: '0.05em',
                  textTransform: 'uppercase',
                  lineHeight: '14px',
                  whiteSpace: 'nowrap',
                }}
              >
                Before
              </span>
            )}
            <span
              style={{
                width: 34,
                height: 34,
                borderRadius: 11,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: sel ? 'rgba(255,255,255,0.2)' : accL,
              }}
            >
              {icon(18, sel ? '#fff' : acc)}
            </span>
            <span
              style={{
                maxWidth: '100%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {value}
            </span>
          </button>
        );
      })}
    </div>
  );

  /* Language / City searchable row */
  const POPULAR_LANGS = [
    'Any',
    'Hindi',
    'English',
    'Telugu',
    'Tamil',
    'Kannada',
    'Bengali',
    'Marathi',
    'Punjabi',
  ];

  const POPULAR_CITIES = [
    'Hyderabad',
    'Bengaluru',
    'Mumbai',
    'Delhi',
    'Chennai',
    'Pune',
    'Kolkata',
    'Ahmedabad',
  ];

  const DropRow = ({ fieldKey, label, icon, opts }) => {
    const isOpen = openSec === fieldKey;
    const q = searches[fieldKey] || '';
    const cur = draft[fieldKey];
    const prev = initial[fieldKey];
    const isLang = fieldKey === 'language';
    const isCity = fieldKey === 'city';
    const hasQ = q.trim().length > 0;
    const vis = hasQ
      ? opts.filter((o) => o.toLowerCase().includes(q.toLowerCase()))
      : opts;

    const popularList = isLang ? POPULAR_LANGS : isCity ? POPULAR_CITIES : [];
    const restList = hasQ ? [] : vis.filter((o) => !popularList.includes(o));

    const OptionBtn = ({ val }) => {
      const sel = cur === val;
      const was = !sel && prev === val;
      return (
        <button
          key={val}
          onClick={() => {
            pick(fieldKey, val);
            if (fieldKey !== 'city') setOpenSec(null);
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            width: '100%',
            padding: '9px 14px',
            background: sel ? accL : 'transparent',
            border: 'none',
            cursor: 'pointer',
            textAlign: 'left',
            fontFamily: 'inherit',
            WebkitTapHighlightColor: 'transparent',
          }}
        >
          <span
            style={{
              flex: 1,
              fontSize: 13,
              fontWeight: sel ? 700 : 400,
              color: sel ? acc : t1,
            }}
          >
            {val}
          </span>
          {was && (
            <span
              style={{
                fontSize: 9.5,
                fontWeight: 800,
                color: acc,
                letterSpacing: '0.04em',
                textTransform: 'uppercase',
                marginRight: 6,
              }}
            >
              Before
            </span>
          )}
          {sel && (
            <span
              style={{
                width: 18,
                height: 18,
                borderRadius: '50%',
                background: acc,
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <IcoCheck sz={10} />
            </span>
          )}
        </button>
      );
    };

    return (
      <div
        style={{
          borderRadius: 16,
          overflow: 'hidden',
          border: `1.5px solid ${isOpen ? acc : bdr}`,
          transition: 'border-color 0.18s',
        }}
      >
        <button
          aria-expanded={isOpen}
          onClick={() => {
            setOpenSec((s) => (s === fieldKey ? null : fieldKey));
            setSearches((s) => ({ ...s, [fieldKey]: '' }));
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            width: '100%',
            minHeight: 58,
            padding: '8px 14px 8px 10px',
            background: surf,
            border: 'none',
            cursor: 'pointer',
            fontFamily: 'inherit',
            WebkitTapHighlightColor: 'transparent',
          }}
        >
          <span
            style={{
              width: 38,
              height: 38,
              borderRadius: 12,
              background: accL,
              color: acc,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {icon}
          </span>
          <span
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: 2,
            }}
          >
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: t2,
                letterSpacing: '0.02em',
              }}
            >
              {label}
            </span>
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                maxWidth: '100%',
              }}
            >
              {prev !== cur && (
                <>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 500,
                      color: t2,
                      textDecoration: 'line-through',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {prev}
                  </span>
                  <svg
                    width="11"
                    height="11"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke={t2}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    style={{ flexShrink: 0 }}
                  >
                    <line x1="5" y1="12" x2="19" y2="12" />
                    <polyline points="12 5 19 12 12 19" />
                  </svg>
                </>
              )}
              <span
                style={{
                  fontSize: 14.5,
                  fontWeight: 700,
                  color: t1,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {cur}
              </span>
            </span>
          </span>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke={isOpen ? acc : t2}
            strokeWidth="2.5"
            strokeLinecap="round"
            style={{
              flexShrink: 0,
              transform: isOpen ? 'rotate(180deg)' : 'none',
              transition: 'transform 0.2s',
            }}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>

        {isOpen && (
          <>
            {/* Backdrop tap outside the popup to dismiss */}
            <div
              onClick={() => setOpenSec(null)}
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 10000,
                background: dm ? 'rgba(0,0,0,0.55)' : 'rgba(15,15,30,0.4)',
              }}
            />
            <div
              role="dialog"
              aria-label={label}
              style={{
                position: 'fixed',
                left: 16,
                right: 16,
                bottom: 'calc(env(safe-area-inset-bottom) + 20px)',
                zIndex: 10001,
                maxHeight: '62vh',
                display: 'flex',
                flexDirection: 'column',
                borderRadius: 20,
                overflow: 'hidden',
                background: card,
                border: `1px solid ${bdr}`,
                boxShadow: dm
                  ? '0 24px 64px rgba(0,0,0,0.6)'
                  : '0 24px 64px rgba(0,0,0,0.3)',
                animation: 'pmPopIn 0.18s cubic-bezier(0.22,1,0.36,1)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '14px 14px 10px',
                  flexShrink: 0,
                }}
              >
                <span style={{ color: acc, display: 'flex', flexShrink: 0 }}>
                  {icon}
                </span>
                <span
                  style={{ flex: 1, fontSize: 14, fontWeight: 700, color: t1 }}
                >
                  {label}
                </span>
                <button
                  onClick={() => setOpenSec(null)}
                  aria-label="Close"
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: '50%',
                    background: surf,
                    border: 'none',
                    cursor: 'pointer',
                    color: t2,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <IcoX sz={10} />
                </button>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 14px',
                  borderBottom: `1px solid ${bdr}`,
                  flexShrink: 0,
                }}
              >
                <IcoSearch sz={12} color={t2} />
                <input
                  autoFocus
                  value={q}
                  onChange={(e) =>
                    setSearches((s) => ({ ...s, [fieldKey]: e.target.value }))
                  }
                  placeholder={`Search ${label.toLowerCase()}...`}
                  style={{
                    flex: 1,
                    border: 'none',
                    background: 'transparent',
                    outline: 'none',
                    fontSize: 13,
                    color: t1,
                    fontFamily: 'inherit',
                  }}
                />
                {q && (
                  <button
                    onClick={() =>
                      setSearches((s) => ({ ...s, [fieldKey]: '' }))
                    }
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: t2,
                      display: 'flex',
                      padding: 0,
                    }}
                  >
                    <IcoX sz={10} />
                  </button>
                )}
              </div>
              <div style={{ overflowY: 'auto', flex: 1 }}>
                {hasQ ? (
                  <>
                    {vis.map((val) => (
                      <OptionBtn key={val} val={val} />
                    ))}
                    {vis.length === 0 && (
                      <div
                        style={{
                          padding: 20,
                          textAlign: 'center',
                          color: t2,
                          fontSize: 13,
                        }}
                      >
                        No results
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    {popularList.length > 0 && (
                      <>
                        <div
                          style={{
                            padding: '6px 14px 4px',
                            fontSize: 10.5,
                            fontWeight: 700,
                            color: t2,
                            letterSpacing: '0.06em',
                            textTransform: 'uppercase',
                          }}
                        >
                          Popular
                        </div>
                        {popularList.map((val) => (
                          <OptionBtn key={val} val={val} />
                        ))}
                        {restList.length > 0 && (
                          <div
                            style={{
                              margin: '4px 14px',
                              borderTop: `1px solid ${bdr}`,
                            }}
                          />
                        )}
                        {restList.length > 0 && (
                          <div
                            style={{
                              padding: '6px 14px 4px',
                              fontSize: 10.5,
                              fontWeight: 700,
                              color: t2,
                              letterSpacing: '0.06em',
                              textTransform: 'uppercase',
                            }}
                          >
                            All
                          </div>
                        )}
                      </>
                    )}
                    {restList.map((val) => (
                      <OptionBtn key={val} val={val} />
                    ))}
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    );
  };

  /*
   * Locality multi-select within the chosen city. Hidden entirely until a real city is
   * picked (no disabled placeholder row), and visually nested under City when it is shown,
   * so the City -> Locality dependency reads as a hierarchy instead of 3 equal, flat rows.
   */
  const LocalityRow = () => {
    const hasCity = !!draft.city && draft.city !== 'Anywhere';
    if (!hasCity) return null;

    const isOpen = openSec === 'locality';
    const q = searches.locality || '';
    const opts = localitiesForCity(draft.city);
    const vis = q.trim()
      ? opts.filter((o) => o.toLowerCase().includes(q.toLowerCase()))
      : opts;
    const cur = locsOf(draft);
    const prev = locsOf(initial);

    const summary = (list, city) => {
      if (!city || city === 'Anywhere') return 'Anywhere';
      if (!list.length) return `All of ${city}`;
      return list.length > 2
        ? `${list.slice(0, 2).join(', ')} +${list.length - 2}`
        : list.join(', ');
    };

    const curLabel = summary(cur, draft.city);
    const prevLabel = summary(prev, initial.city);

    return (
      <div style={{ marginLeft: 16, position: 'relative' }}>
        {/* Connector showing Locality narrows the City picked above */}
        <span
          style={{
            position: 'absolute',
            left: -12,
            top: -5,
            bottom: '50%',
            width: 10,
            borderLeft: `1.5px solid ${bdr}`,
            borderBottom: `1.5px solid ${bdr}`,
            borderRadius: '0 0 0 8px', // TODO: verify OCR (rendered as "1000 8px'" in PDF)
          }}
        />
        <div
          style={{
            borderRadius: 16,
            overflow: 'hidden',
            border: `1.5px solid ${isOpen ? acc : bdr}`,
            transition: 'border-color 0.18s',
          }}
        >
          <button
            aria-expanded={isOpen}
            onClick={() => {
              setOpenSec((s) => (s === 'locality' ? null : 'locality'));
              setSearches((s) => ({ ...s, locality: '' }));
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              width: '100%',
              minHeight: 54,
              padding: '7px 14px 7px 10px',
              background: surf,
              border: 'none',
              cursor: 'pointer',
              fontFamily: 'inherit',
              WebkitTapHighlightColor: 'transparent',
            }}
          >
            <span
              style={{
                width: 34,
                height: 34,
                borderRadius: 11,
                background: accL,
                color: acc,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <IcoPin sz={13} />
            </span>
            <span
              style={{
                flex: 1,
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 2,
              }}
            >
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: t2,
                  letterSpacing: '0.02em',
                }}
              >
                Within {draft.city}
              </span>
              <span
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  maxWidth: '100%',
                  minWidth: 0,
                }}
              >
                {prevLabel !== curLabel && (
                  <>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 500,
                        color: t2,
                        textDecoration: 'line-through',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        maxWidth: 90,
                      }}
                    >
                      {prevLabel}
                    </span>
                    <svg
                      width="11"
                      height="11"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke={t2}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      style={{ flexShrink: 0 }}
                    >
                      <line x1="5" y1="12" x2="19" y2="12" />
                      <polyline points="12 5 19 12 12 19" />
                    </svg>
                  </>
                )}
                <span
                  style={{
                    fontSize: 14,
                    fontWeight: 700,
                    color: t1,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {curLabel}
                </span>
              </span>
            </span>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke={isOpen ? acc : t2}
              strokeWidth="2.5"
              strokeLinecap="round"
              style={{
                flexShrink: 0,
                transform: isOpen ? 'rotate(180deg)' : 'none',
                transition: 'transform 0.2s',
              }}
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>

          {isOpen && (
            <>
              {/* Backdrop tap outside the popup to dismiss */}
              <div
                onClick={() => setOpenSec(null)}
                style={{
                  position: 'fixed',
                  inset: 0,
                  zIndex: 10000,
                  background: dm ? 'rgba(0,0,0,0.55)' : 'rgba(15,15,30,0.4)',
                }}
              />
              <div
                role="dialog"
                aria-label={`Localities in ${draft.city}`}
                style={{
                  position: 'fixed',
                  left: 16,
                  right: 16,
                  bottom: 'calc(env(safe-area-inset-bottom) + 20px)',
                  zIndex: 10001,
                  maxHeight: '62vh',
                  display: 'flex',
                  flexDirection: 'column',
                  borderRadius: 20,
                  overflow: 'hidden',
                  background: card,
                  border: `1px solid ${bdr}`,
                  boxShadow: dm
                    ? '0 24px 64px rgba(0,0,0,0.6)'
                    : '0 24px 64px rgba(0,0,0,0.3)',
                  animation: 'pmPopIn 0.18s cubic-bezier(0.22,1,0.36,1)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '14px 14px 10px',
                    flexShrink: 0,
                  }}
                >
                  <span style={{ color: acc, display: 'flex', flexShrink: 0 }}>
                    <IcoPin sz={14} />
                  </span>
                  <span
                    style={{ flex: 1, fontSize: 14, fontWeight: 700, color: t1 }}
                  >
                    Within {draft.city}
                  </span>
                  <button
                    onClick={() => setOpenSec(null)}
                    aria-label="Close"
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: '50%',
                      background: surf,
                      border: 'none',
                      cursor: 'pointer',
                      color: t2,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <IcoX sz={10} />
                  </button>
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 14px',
                    borderBottom: `1px solid ${bdr}`,
                    flexShrink: 0,
                  }}
                >
                  <IcoSearch sz={12} color={t2} />
                  <input
                    autoFocus
                    value={q}
                    onChange={(e) =>
                      setSearches((s) => ({ ...s, locality: e.target.value }))
                    }
                    placeholder={`Search ${draft.city} localities...`}
                    style={{
                      flex: 1,
                      border: 'none',
                      background: 'transparent',
                      outline: 'none',
                      fontSize: 13,
                      color: t1,
                      fontFamily: 'inherit',
                    }}
                  />
                  {q && (
                    <button
                      onClick={() =>
                        setSearches((s) => ({ ...s, locality: '' }))
                      }
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: t2,
                        display: 'flex',
                        padding: 0,
                      }}
                    >
                      <IcoX sz={10} />
                    </button>
                  )}
                </div>
                <div style={{ overflowY: 'auto', flex: 1 }}>
                  {/* All of city option */}
                  <button
                    onClick={() => {
                      if (cur.length) commit({ ...draft, localities: [] });
                    }}
                    style={{
                      display: 'flex',
                      width: '100%',
                      alignItems: 'center',
                      padding: '9px 14px',
                      background: !cur.length ? accL : 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontFamily: 'inherit',
                      WebkitTapHighlightColor: 'transparent',
                    }}
                  >
                    <span
                      style={{
                        flex: 1,
                        fontSize: 13,
                        fontWeight: !cur.length ? 700 : 400,
                        color: !cur.length ? acc : t1,
                      }}
                    >
                      All of {draft.city}
                    </span>
                    {cur.length > 0 &&
                      !prev.length &&
                      initial.city === draft.city && (
                        <span
                          style={{
                            fontSize: 9.5,
                            fontWeight: 800,
                            color: acc,
                            letterSpacing: '0.04em',
                            textTransform: 'uppercase',
                            marginRight: 6,
                          }}
                        >
                          Before
                        </span>
                      )}
                  </button>

                  {q.trim() ? (
                    <>
                      {/* Search results flat */}
                      {vis.map((val) => {
                        const sel = cur.includes(val);
                        const was = !sel && prev.includes(val);
                        return (
                          <button
                            key={val}
                            role="checkbox"
                            aria-checked={sel}
                            onClick={() => toggleLocality(val)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                              width: '100%',
                              padding: '9px 14px',
                              background: sel ? accL : 'transparent',
                              border: 'none',
                              cursor: 'pointer',
                              textAlign: 'left',
                              fontFamily: 'inherit',
                              WebkitTapHighlightColor: 'transparent',
                            }}
                          >
                            <span
                              style={{
                                width: 16,
                                height: 16,
                                borderRadius: 4,
                                flexShrink: 0,
                                border: `1.5px ${was ? 'dashed' : 'solid'} ${
                                  sel || was ? acc : bdr
                                }`,
                                background: sel ? acc : 'transparent',
                                color: '#fff',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              {sel && <IcoCheck sz={9} />}
                            </span>
                            <span
                              style={{
                                flex: 1,
                                fontSize: 13,
                                fontWeight: sel ? 700 : 400,
                                color: sel ? acc : t1,
                              }}
                            >
                              {val}
                            </span>
                            {was && (
                              <span
                                style={{
                                  fontSize: 9.5,
                                  fontWeight: 800,
                                  color: acc,
                                  letterSpacing: '0.04em',
                                  textTransform: 'uppercase',
                                  marginRight: 6,
                                }}
                              >
                                Before
                              </span>
                            )}
                          </button>
                        );
                      })}
                      {vis.length === 0 && (
                        <div
                          style={{
                            padding: 20,
                            textAlign: 'center',
                            color: t2,
                            fontSize: 13,
                          }}
                        >
                          No results
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      {/* Zone-grouped sections */}
                      {Object.entries(CITY_LOCALITIES[draft.city] || {}).map(
                        ([zone, zoneOpts]) => (
                          <div key={zone}>
                            <div
                              style={{
                                padding: '8px 14px 4px',
                                fontSize: 10.5,
                                fontWeight: 700,
                                color: t2,
                                letterSpacing: '0.06em',
                                textTransform: 'uppercase',
                                background: dm
                                  ? 'rgba(255,255,255,0.03)'
                                  : 'rgba(0,0,0,0.025)',
                              }}
                            >
                              {zone}
                            </div>
                            {zoneOpts.map((val) => {
                              const sel = cur.includes(val);
                              const was = !sel && prev.includes(val);
                              return (
                                <button
                                  key={val}
                                  role="checkbox"
                                  aria-checked={sel}
                                  onClick={() => toggleLocality(val)}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 10,
                                    width: '100%',
                                    padding: '8px 14px',
                                    background: sel ? accL : 'transparent',
                                    border: 'none',
                                    cursor: 'pointer',
                                    textAlign: 'left',
                                    fontFamily: 'inherit',
                                    WebkitTapHighlightColor: 'transparent',
                                  }}
                                >
                                  <span
                                    style={{
                                      width: 16,
                                      height: 16,
                                      borderRadius: 4,
                                      flexShrink: 0,
                                      border: `1.5px ${
                                        was ? 'dashed' : 'solid'
                                      } ${sel || was ? acc : bdr}`,
                                      background: sel ? acc : 'transparent',
                                      color: '#fff',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                    }}
                                  >
                                    {sel && <IcoCheck sz={9} />}
                                  </span>
                                  <span
                                    style={{
                                      flex: 1,
                                      fontSize: 13,
                                      fontWeight: sel ? 700 : 400,
                                      color: sel ? acc : t1,
                                    }}
                                  >
                                    {val}
                                  </span>
                                  {was && (
                                    <span
                                      style={{
                                        fontSize: 9.5,
                                        fontWeight: 800,
                                        color: acc,
                                        letterSpacing: '0.04em',
                                        textTransform: 'uppercase',
                                        marginRight: 6,
                                      }}
                                    >
                                      Before
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )
                      )}
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    );
  };

  const sectionCard = {
    background: card,
    borderRadius: 20,
    padding: '14px 14px 16px',
    border: `1px solid ${bdr}`,
    boxShadow: dm
      ? 'none'
      : '0 1px 2px rgba(15,23,42,0.04), 0 4px 14px rgba(15,23,42,0.04)',
  };

  const sectionHead = (title, desc) => (
    <div style={{ marginBottom: 12, padding: '0 2px' }}>
      <div
        style={{
          fontSize: 14.5,
          fontWeight: 750,
          color: t1,
          letterSpacing: '-0.15px',
        }}
      >
        {title}
      </div>
      {desc && (
        <div
          style={{ fontSize: 12, color: t2, marginTop: 2, lineHeight: 1.35 }}
        >
          {desc}
        </div>
      )}
    </div>
  );

  const sheetStyle = centered
    ? {
        position: 'fixed',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
        zIndex: 9999,
        borderRadius: 26,
        background: bg,
        width: 'min(460px, 94vw)',
        maxHeight: '88dvh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        boxShadow: dm
          ? '0 32px 80px rgba(0,0,0,0.8), 0 0 0 1px rgba(255,255,255,0.06)'
          : '0 32px 80px rgba(0,0,0,0.18)',
        animation: 'pmCenter 0.26s cubic-bezier(0.22,1,0.36,1)',
      }
    : {
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: 9999,
        borderRadius: '26px 26px 0 0',
        background: bg,
        height: 'min(92dvh, 640px)',
        minHeight: 'min(440px, 90dvh)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        paddingBottom: 'calc(env(safe-area-inset-bottom) + 16px)',
        boxShadow: dm
          ? '0 -12px 48px rgba(0,0,0,0.7), 0 0 0 1px rgba(255,255,255,0.06)'
          : '0 -4px 32px rgba(0,0,0,0.12)',
        animation: 'pmUp 0.28s cubic-bezier(0.22,1,0.36,1)',
      };

  return createPortal(
    <>
      <style>{`
        @keyframes pmUp { from { transform: translateY(100%); } to { transform: translateY(0); } }
        @keyframes pmCenter { from { opacity: 0; transform: translate(-50%, -50%) scale(0.96); } to { opacity: 1; transform: translate(-50%, -50%) scale(1); } }
        @keyframes pmPopIn { from { opacity: 0; transform: translateY(10px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
        @media (prefers-reduced-motion: reduce) {
          @keyframes pmUp { from { transform: translateY(0); } }
          @keyframes pmCenter { from { opacity: 1; } }
          @keyframes pmPopIn { from { opacity: 1; } }
        }
      `}</style>

      {/* Backdrop */}
      <div
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9998,
          background: dm ? 'rgba(0,0,0,0.72)' : 'rgba(15,15,30,0.45)',
          backdropFilter: 'blur(6px)',
          WebkitBackdropFilter: 'blur(6px)',
        }}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Match Preferences"
        style={sheetStyle}
      >
        {/* Drag handle */}
        {!centered && (
          <div
            style={{
              width: 40,
              height: 4,
              borderRadius: 2,
              margin: '10px auto 0',
              flexShrink: 0,
              background: dm
                ? 'rgba(255,255,255,0.18)'
                : 'rgba(15,23,42,0.14)',
            }}
          />
        )}

        {/* Header */}
        <div
          style={{
            padding: centered
              ? '20px 18px 14px 20px'
              : '12px 16px 14px 20px',
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 13,
          }}
        >
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 14,
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'linear-gradient(135deg, #059669, #10b981)',
              boxShadow: '0 4px 14px rgba(5,150,105,0.22)',
            }}
          >
            {/* TODO: verify OCR on gear path */}
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#fff"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: 19,
                fontWeight: 800,
                color: t1,
                letterSpacing: '-0.4px',
                lineHeight: 1.2,
              }}
            >
              Match Preferences
            </div>
            <div
              aria-live="polite"
              style={{
                fontSize: 12,
                color: changed ? acc : t2,
                fontWeight: changed ? 600 : 500,
                marginTop: 3,
                display: 'flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              {changed && <IcoCheck sz={10} />}
              {changed ? 'Saved automatically' : 'Changes save automatically'}
            </div>
          </div>
          <button
            ref={firstFocusRef}
            onClick={onClose}
            aria-label="Close preferences"
            style={{
              width: 40,
              height: 40,
              borderRadius: '50%',
              background: card,
              border: `1px solid ${bdr}`,
              cursor: 'pointer',
              color: t2,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              WebkitTapHighlightColor: 'transparent',
            }}
          >
            <IcoX sz={11} />
          </button>
        </div>

        {/* Body */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '2px 14px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {/* Purpose */}
          <section style={sectionCard}>
            {sectionHead(
              'Purpose',
              draft.purpose && PURPOSE_DESC[draft.purpose]
            )}
            <PillRow fieldKey="purpose" opts={PREF_PURPOSE_OPTS} />
          </section>

          {/* Vibe */}
          <section style={sectionCard}>
            {sectionHead('Vibe', draft.mood && MOOD_DESC[draft.mood])}
            <PillRow fieldKey="mood" opts={PREF_MOOD_OPTS} />
          </section>

          {/* Language + City + Locality */}
          <section style={sectionCard}>
            {sectionHead(
              'Location & language',
              "Who you'd like to be matched with"
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <DropRow
                fieldKey="language"
                label="Language"
                icon={<IcoGlobe sz={14} />}
                opts={PREF_LANGUAGES}
              />
              <DropRow
                fieldKey="city"
                label="City"
                icon={<IcoPin sz={14} />}
                opts={PREF_CITIES}
              />
              {/* Called, not mounted, so ticking a locality keeps the list's scroll position */}
              {LocalityRow()}
            </div>
          </section>
        </div>
      </div>
    </>,
    document.body
  );
}

/*
 * PrefsChipsRow: the canonical preference chip row used by all pages.
 * Props:
 *   prefs            - current prefs object (purpose, mood, language, city)
 *   onChangePrefs    - called with updated prefs when user picks an option
 *   onOpenModal      - called when the sliders/gear button is clicked
 *   darkMode         - boolean
 *   filterBadgeCount - optional number; shows a red badge on the sliders btn
 *   liveEdit         - true on a search status screen; otherwise the row locks while a search runs
 */
export function PrefsChipsRow({
  prefs,
  onChangePrefs,
  onOpenModal,
  darkMode,
  filterBadgeCount = 0,
  visibleFields,
  liveEdit = false,
}) {
  const [openField, setOpenField] = useState(null);
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(isPayerSearching);

  useEffect(() => {
    const sync = () => setSearching(isPayerSearching());
    window.addEventListener('bloop:mm-change', sync);
    return () => window.removeEventListener('bloop:mm-change', sync);
  }, []);

  const locked = searching && !liveEdit;

  useEffect(() => {
    if (locked) setOpenField(null);
  }, [locked]);

  const wrapRef = useRef(null);
  const portalUpdateRef = useRef(null);
  const scrollRef = useRef(null);
  const chipsWidthRef = useRef(0);

  // Infinite loop scroll: jump back to middle copy when near either end
  const onChipsScroll = () => {
    const el = scrollRef.current;
    if (!el || !chipsWidthRef.current) return;
    const w = chipsWidthRef.current;
    if (el.scrollLeft < w * 0.25) el.scrollLeft += w;
    else if (el.scrollLeft > w * 1.75) el.scrollLeft -= w;
  };

  // After render, measure one copy width and init scroll position to middle copy
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // Width of one copy = total scrollWidth / 3
    const w = el.scrollWidth / 3;
    chipsWidthRef.current = w;
    el.scrollLeft = w;
  }, []);

  const pickOption = (key, value) => {
    onChangePrefs({ ...prefs, [key]: value });
    setOpenField(null);
    setSearch('');
  };

  const border = 'var(--border-color)';
  const bg = 'var(--bg-page)';
  const dropBg = 'var(--bg-card)';
  const textPrime = 'var(--text-primary)';
  const textMuted = 'var(--text-secondary)';
  const rowDiv = 'var(--border-color)';
  const chipOpenBg = 'var(--tag-bg)';

  const purposeIcon = (v, sz, c) => {
    const o = PREF_PURPOSE_OPTS.find((x) => x.value === v);
    return o ? o.icon(sz, c) : null;
  };

  const moodIcon = (v, sz, c) => {
    const o = PREF_MOOD_OPTS.find((x) => x.value === v);
    return o ? o.icon(sz, c) : null;
  };

  const allFields = [
    {
      key: 'purpose',
      icon: purposeIcon(
        prefs.purpose,
        12,
        openField === 'purpose' ? '#059669' : textMuted
      ),
      label: 'Purpose',
      value: prefs.purpose,
    },
    {
      key: 'mood',
      icon: moodIcon(
        prefs.mood,
        12,
        openField === 'mood' ? '#059669' : textMuted
      ),
      label: 'Vibe',
      value: prefs.mood,
    },
    {
      key: 'language',
      icon: <IcoGlobe sz={12} />,
      label: 'Language',
      value: prefs.language,
    },
    {
      key: 'city',
      icon: <IcoPin sz={12} />,
      label: 'City',
      value: prefs.city,
    },
  ];

  const fields = visibleFields
    ? allFields.filter((f) => visibleFields.includes(f.key))
    : allFields;

  const hasSearch = openField === 'language' || openField === 'city';

  const listItems =
    openField === 'mood'
      ? PREF_MOOD_OPTS
      : openField === 'language'
        ? PREF_LANGUAGES.filter((l) =>
            l.toLowerCase().includes(search.toLowerCase())
          ).map((v) => ({ value: v }))
        : openField === 'city'
          ? PREF_CITIES.filter((c) =>
              c.toLowerCase().includes(search.toLowerCase())
            ).map((v) => ({ value: v }))
          : openField === 'purpose'
            ? PREF_PURPOSE_OPTS
            : [];

  return (
    <div style={{ padding: '12px 0 4px' }}>
      {locked && (
        <div
          style={{
            fontSize: 11.5,
            fontWeight: 600,
            color: textMuted,
            marginBottom: 8,
          }}
        >
          Search in progress — change filters from the search bar
        </div>
      )}
      <div
        ref={wrapRef}
        aria-disabled={locked || undefined}
        style={locked ? { opacity: 0.5, pointerEvents: 'none' } : undefined}
      >
        <div
          ref={scrollRef}
          onScroll={onChipsScroll}
          style={{
            display: 'flex',
            gap: 8,
            overflowX: 'auto',
            scrollbarWidth: 'none',
            msOverflowStyle: 'none',
            alignItems: 'center',
            paddingBottom: 2,
          }}
        >
          {/* Sliders/settings button fixed, not part of loop */}
          <button
            onClick={onOpenModal}
            disabled={locked}
            aria-label="All preferences"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 38,
              height: 38,
              borderRadius: 12,
              flexShrink: 0,
              border: 'none',
              position: 'relative',
              background: 'linear-gradient(135deg, #059669, #10b981)',
              cursor: 'pointer',
              padding: 0,
              color: '#fff',
              boxShadow: darkMode
                ? '0 2px 14px rgba(5,150,105,0.55), 0 0 0 1px rgba(5,150,105,0.30)'
                : '0 2px 12px rgba(5,150,105,0.45), 0 0 0 1px rgba(5,150,105,0.28)',
              transition: 'box-shadow 0.25s, transform 0.14s',
            }}
          >
            {/* TODO: verify OCR on icon path */}
            <svg
              width={15}
              height={15}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
            {filterBadgeCount > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: -5,
                  right: -5,
                  minWidth: 16,
                  height: 16,
                  borderRadius: 8,
                  background: '#ef4444',
                  color: '#fff',
                  fontSize: 9,
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '0 3px',
                  border: `1.5px solid ${darkMode ? '#07090f' : '#f5f4fe'}`,
                }}
              >
                {filterBadgeCount}
              </span>
            )}
          </button>

          {/* Three copies of chips for infinite loop scroll */}
          {[0, 1, 2].flatMap((copy) =>
            fields.map(({ key, icon, label, value }) => {
              const isOpen = openField === key;
              return (
                <button
                  key={`${copy}-${key}`}
                  onClick={() => {
                    setOpenField((f) => (f === key ? null : key));
                    setSearch('');
                  }}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 4,
                    padding: '9px 12px',
                    borderRadius: 12,
                    flexShrink: 0,
                    minWidth: 96,
                    background: isOpen ? chipOpenBg : bg,
                    border: isOpen
                      ? '1.5px solid #059669'
                      : `1px solid ${border}`,
                    cursor: 'pointer',
                    textAlign: 'left',
                    fontFamily: 'inherit',
                    transition: 'border-color 0.15s, background 0.15s',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 4,
                      color: isOpen ? '#059669' : textMuted,
                    }}
                  >
                    {icon}
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 600,
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                      }}
                    >
                      {label}
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 12.5,
                        fontWeight: 700,
                        color: isOpen ? '#059669' : textPrime,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {value}
                    </span>
                    <span
                      style={{
                        color: isOpen ? '#059669' : textMuted,
                        display: 'flex',
                        marginLeft: 1,
                      }}
                    >
                      {isOpen ? <IcoChevU sz={9} /> : <IcoChevD sz={9} />}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Portal dropdown */}
        {openField && (
          <PrefsDropPortal
            wrapRef={wrapRef}
            onClose={() => {
              setOpenField(null);
              setSearch('');
            }}
            updateRefProp={portalUpdateRef}
          >
            <div
              style={{
                background: dropBg,
                borderRadius: 16,
                border: `1px solid ${border}`,
                boxShadow: darkMode
                  ? '0 8px 32px rgba(0,0,0,0.65)'
                  : '0 8px 32px rgba(0,0,0,0.14)',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                flex: 1,
                minHeight: 0,
              }}
            >
              {hasSearch && (
                <div
                  style={{
                    padding: '10px 14px',
                    borderBottom: `1px solid ${rowDiv}`,
                    background: dropBg,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      background: darkMode ? '#262840' : '#f1f5f9',
                      borderRadius: 10,
                      padding: '8px 12px',
                    }}
                  >
                    <IcoSearch sz={13} color={textMuted} />
                    <input
                      autoFocus
                      placeholder={
                        openField === 'language'
                          ? 'Search languages...'
                          : 'Search cities...'
                      }
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      onBlur={() =>
                        setTimeout(() => portalUpdateRef.current?.(), 320)
                      }
                      style={{
                        border: 'none',
                        background: 'transparent',
                        outline: 'none',
                        fontSize: 13,
                        color: textPrime,
                        flex: 1,
                        fontFamily: 'inherit',
                      }}
                    />
                  </div>
                </div>
              )}

              <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
                {listItems.map((item, idx) => {
                  const val = item.value;
                  const isSel = prefs[openField] === val;
                  return (
                    <button
                      key={val}
                      onClick={() => pickOption(openField, val)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        width: '100%',
                        padding: '11px 16px',
                        background: isSel
                          ? darkMode
                            ? 'rgba(5,150,105,0.14)'
                            : 'rgba(5,150,105,0.07)'
                          : dropBg,
                        border: 'none',
                        cursor: 'pointer',
                        textAlign: 'left',
                        fontFamily: 'inherit',
                        borderBottom:
                          idx < listItems.length - 1
                            ? `1px solid ${rowDiv}`
                            : 'none',
                      }}
                    >
                      {(() => {
                        const ic = isSel ? '#059669' : textMuted;
                        if (openField === 'mood') {
                          return (
                            <span
                              style={{
                                color: ic,
                                display: 'flex',
                                flexShrink: 0,
                              }}
                            >
                              {item.icon(17, ic)}
                            </span>
                          );
                        }
                        if (openField === 'purpose') {
                          return (
                            <span
                              style={{
                                color: ic,
                                display: 'flex',
                                flexShrink: 0,
                              }}
                            >
                              {item.icon(15, ic)}
                            </span>
                          );
                        }
                        return (
                          <span
                            style={{
                              color: ic,
                              display: 'flex',
                              flexShrink: 0,
                            }}
                          >
                            {openField === 'language' ? (
                              <IcoGlobe sz={15} />
                            ) : (
                              <IcoPin sz={15} />
                            )}
                          </span>
                        );
                      })()}
                      <span
                        style={{
                          fontSize: 13,
                          fontWeight: isSel ? 700 : 500,
                          color: isSel ? '#059669' : textPrime,
                          flex: 1,
                        }}
                      >
                        {val}
                      </span>
                      {isSel && (
                        <span
                          style={{
                            color: '#059669',
                            display: 'flex',
                            flexShrink: 0,
                          }}
                        >
                          <IcoCheck sz={14} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                style={{
                  padding: '10px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  borderTop: `1px solid ${rowDiv}`,
                  background: dropBg,
                }}
              >
                <span style={{ color: textMuted, display: 'flex' }}>
                  <IcoInfo sz={13} />
                </span>
                <span
                  style={{
                    fontSize: 11.5,
                    color: textMuted,
                    fontWeight: 500,
                  }}
                >
                  {(() => {
                    const m = {
                      mood: 'vibes',
                      language: 'languages',
                      city: 'cities',
                      purpose: 'purposes',
                    };
                    return `Learn more about ${m[openField] || 'preferences'}`;
                  })()}
                </span>
              </div>
            </div>
          </PrefsDropPortal>
        )}
      </div>
    </div>
  );
}
