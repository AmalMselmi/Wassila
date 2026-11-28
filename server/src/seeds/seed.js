import bcrypt from 'bcrypt';
import { env } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { BCRYPT_COST } from '../config/security.js';
import * as models from '../models/index.js';

const {
  User,
  VerificationRequest,
  AuditLog,
  Notification,
  Product,
  AgriculturalBatch,
  TraceabilityEvent,
  Order,
  Demand,
  DemandContribution,
  Harvest,
  Trip,
  TripRequest,
  TrustedContact,
  ForumPost,
  Comment,
  ForumLike,
  ForumReport,
  AgriculturalResource,
} = models;

// Documented demo credential. For local development only, never for production.
const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'Demo-Wassila-2026!';

const DAY_MS = 24 * 60 * 60 * 1000;
const inDays = (days) => new Date(Date.now() + days * DAY_MS);

function makeUser(passwordHash, fields) {
  const { identityStatus = 'verified', ...rest } = fields;
  return {
    passwordHash,
    language: 'fr',
    consent: { acceptedAt: new Date(), termsVersion: 'demo-1' },
    verification: {
      phoneVerified: true,
      phoneVerifiedAt: new Date(),
      identityStatus,
      ...(identityStatus === 'verified' && {
        identityMethod: 'manual',
        identityVerifiedAt: new Date(),
      }),
    },
    ...rest,
  };
}

// Uses the raw driver so the append-only audit log can also be cleared (development only).
async function wipeAllCollections() {
  for (const model of Object.values(models)) {
    await model.collection.deleteMany({});
  }
}

async function seed() {
  console.log(`Hashing the demo password with bcrypt (cost ${BCRYPT_COST})...`);
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, BCRYPT_COST);

  // ---------- Users ----------
  const specs = {
    admin: makeUser(passwordHash, {
      username: 'admin.demo',
      displayName: 'Admin Demo',
      phone: '+21600000001',
      role: 'admin',
      governorate: 'tunis',
      gender: 'female',
    }),
    salma: makeUser(passwordHash, {
      username: 'salma.sfax',
      displayName: 'Salma',
      phone: '+21600000002',
      role: 'member',
      governorate: 'sfax',
      gender: 'female',
      language: 'ar',
      bio: 'Productrice d’olives à Sfax. Récolte familiale, méthode traditionnelle.',
    }),
    leila: makeUser(passwordHash, {
      username: 'leila.tozeur',
      displayName: 'Leila',
      phone: '+21600000003',
      role: 'member',
      governorate: 'tozeur',
      gender: 'female',
      bio: 'Productrice de dattes Deglet Nour dans l’oasis de Tozeur.',
    }),
    rim: makeUser(passwordHash, {
      username: 'rim.expert',
      displayName: 'Rim',
      phone: '+21600000004',
      role: 'member',
      governorate: 'sousse',
      gender: 'female',
      expertProfile: {
        isExpert: true,
        specializations: ['olivier', 'irrigation'],
        yearsOfExperience: 12,
        qualification: 'Ingénieure agronome (profil de démonstration)',
        services: 'Conseils de culture et d’irrigation pour petites exploitations.',
      },
    }),
    hanen: makeUser(passwordHash, {
      username: 'hanen.kairouan',
      displayName: 'Hanen',
      phone: '+21600000005',
      role: 'member',
      governorate: 'kairouan',
      gender: 'female',
      identityStatus: 'pending',
      bio: 'Artisane, tapis en laine tissés à la main.',
    }),
    nour: makeUser(passwordHash, {
      username: 'nour.acheteuse',
      displayName: 'Nour',
      phone: '+21600000006',
      role: 'member',
      governorate: 'tunis',
      gender: 'female',
      bio: 'Acheteuse pour une petite conserverie.',
    }),
    karim: makeUser(passwordHash, {
      username: 'karim.transport',
      displayName: 'Karim',
      phone: '+21600000007',
      role: 'transporter',
      governorate: 'sfax',
      gender: 'male',
      transporterProfile: {
        vehicleType: 'truck',
        vehicleModel: 'Camion 3,5 t (démo)',
        plateNumber: '000 TUN 0000',
        seats: 2,
        cargoCapacityKg: 3000,
      },
    }),
    ines: makeUser(passwordHash, {
      username: 'ines.transport',
      displayName: 'Ines',
      phone: '+21600000008',
      role: 'transporter',
      governorate: 'sousse',
      gender: 'female',
      transporterProfile: {
        vehicleType: 'car',
        vehicleModel: 'Voiture 5 places (démo)',
        plateNumber: '000 TUN 0001',
        seats: 4,
        cargoCapacityKg: 150,
      },
    }),
  };

  const keys = Object.keys(specs);
  const createdUsers = await User.create(Object.values(specs));
  const u = Object.fromEntries(keys.map((key, index) => [key, createdUsers[index]]));

  await VerificationRequest.create({
    user: u.hanen._id,
    method: 'cooperative',
    cooperativeName: 'Coopérative artisanale (démo)',
    status: 'pending',
  });

  // ---------- Traceability ----------
  const batchOlive = await AgriculturalBatch.create({
    producer: u.salma._id,
    productName: 'Olives de table Chemlali (récolte démo)',
    category: 'olive-products',
    origin: { governorate: 'sfax', locality: 'Sfax' },
    harvestDate: inDays(-12),
    quantity: { amount: 800, unit: 'kg' },
    production: {
      method: 'traditional',
      practices: 'Récolte manuelle. Déclaration de la productrice, non vérifiée par la plateforme.',
    },
  });
  const batchDates = await AgriculturalBatch.create({
    producer: u.leila._id,
    productName: 'Dattes Deglet Nour (récolte démo)',
    category: 'dates',
    origin: { governorate: 'tozeur', locality: 'Tozeur' },
    harvestDate: inDays(-20),
    quantity: { amount: 500, unit: 'kg' },
    production: {
      method: 'traditional',
      practices: 'Séchage naturel. Déclaration de la productrice, non vérifiée par la plateforme.',
    },
  });

  await TraceabilityEvent.create([
    {
      batch: batchOlive._id,
      type: 'batch_created',
      actor: u.salma._id,
      occurredAt: inDays(-12),
      description: 'Lot créé après la récolte.',
    },
    {
      batch: batchOlive._id,
      type: 'storage',
      actor: u.salma._id,
      occurredAt: inDays(-11),
      description: 'Stockage en caisses ventilées.',
    },
    {
      batch: batchOlive._id,
      type: 'listed_for_sale',
      actor: u.salma._id,
      occurredAt: inDays(-9),
      description: 'Mise en vente sur la place de marché.',
    },
    {
      batch: batchDates._id,
      type: 'batch_created',
      actor: u.leila._id,
      occurredAt: inDays(-20),
      description: 'Lot créé après la récolte.',
    },
  ]);

  // ---------- Marketplace ----------
  const pOlives = await Product.create({
    seller: u.salma._id,
    title: 'Olives de table Chemlali',
    description: 'Olives de la récolte de Sfax, vendues au kilo.',
    category: 'olive-products',
    priceMillimes: 4500,
    unit: 'kg',
    quantityAvailable: 600,
    minOrderQuantity: 5,
    governorate: 'sfax',
    batch: batchOlive._id,
  });
  const pOil = await Product.create({
    seller: u.salma._id,
    title: 'Huile d’olive vierge extra (1 L)',
    description: 'Huile pressée à froid, bouteille d’un litre.',
    category: 'olive-products',
    priceMillimes: 30000,
    unit: 'l',
    quantityAvailable: 120,
    governorate: 'sfax',
  });
  const pDates = await Product.create({
    seller: u.leila._id,
    title: 'Dattes Deglet Nour',
    description: 'Dattes de l’oasis de Tozeur, vendues au kilo.',
    category: 'dates',
    priceMillimes: 14000,
    unit: 'kg',
    quantityAvailable: 300,
    minOrderQuantity: 2,
    governorate: 'tozeur',
    batch: batchDates._id,
  });
  await Product.create([
    {
      seller: u.rim._id,
      title: 'Miel de thym',
      description: 'Pot de 500 g, production de petite échelle.',
      category: 'honey',
      priceMillimes: 22000,
      unit: 'piece',
      quantityAvailable: 40,
      governorate: 'sousse',
    },
    {
      seller: u.hanen._id,
      title: 'Tapis en laine tissé main',
      description: 'Tapis artisanal, dimensions 1,2 m x 0,8 m.',
      category: 'textiles',
      priceMillimes: 180000,
      unit: 'piece',
      quantityAvailable: 5,
      governorate: 'kairouan',
    },
  ]);

  const orderPending = await Order.create({
    buyer: u.nour._id,
    seller: u.leila._id,
    product: pDates._id,
    productSnapshot: { title: pDates.title, unit: 'kg', batchCode: batchDates.code },
    quantity: 50,
    unitPriceMillimes: 14000,
    status: 'pending',
    statusHistory: [{ status: 'pending', by: u.nour._id }],
    delivery: { method: 'transport', governorate: 'tunis' },
    buyerNote: 'Livraison à Tunis si possible.',
  });
  const orderDispatched = await Order.create({
    buyer: u.nour._id,
    seller: u.salma._id,
    product: pOil._id,
    productSnapshot: { title: pOil.title, unit: 'l' },
    quantity: 20,
    unitPriceMillimes: 30000,
    status: 'dispatched',
    statusHistory: [
      { status: 'pending', by: u.nour._id },
      { status: 'accepted', by: u.salma._id },
      { status: 'preparing', by: u.salma._id },
      { status: 'dispatched', by: u.salma._id },
    ],
    delivery: { method: 'seller_delivery', governorate: 'tunis' },
  });

  // ---------- Group sale ----------
  const demand = await Demand.create({
    buyer: u.nour._id,
    title: 'Olives pour conserverie',
    description: 'Recherche de 500 kg d’olives de table pour une petite conserverie.',
    productName: 'Olives de table',
    category: 'olive-products',
    quantityNeeded: { amount: 500, unit: 'kg' },
    maxUnitPriceMillimes: 5000,
    governorate: 'tunis',
    neededBy: inDays(30),
    quantityCommitted: 300,
  });
  await DemandContribution.create({
    demand: demand._id,
    producer: u.salma._id,
    quantity: 300,
    unitPriceMillimes: 4200,
    product: pOlives._id,
    batch: batchOlive._id,
    status: 'accepted',
    note: 'Je peux fournir 300 kg de mon lot actuel.',
  });

  // ---------- Harvest and mobility ----------
  const harvest = await Harvest.create({
    organizer: u.salma._id,
    title: 'Récolte des olives à Sfax',
    description: 'Journée de récolte collective. Repas fourni.',
    crop: 'olives',
    startsAt: inDays(7),
    governorate: 'sfax',
    locality: 'Sfax',
    expectedQuantity: { amount: 2000, unit: 'kg' },
    helpersNeeded: 6,
    transportNeeded: true,
    participants: [{ user: u.rim._id }, { user: u.leila._id }],
  });

  const tripCargo = await Trip.create({
    transporter: u.karim._id,
    origin: { governorate: 'sfax', locality: 'Sfax' },
    destination: { governorate: 'tunis', locality: 'Tunis' },
    departureAt: inDays(8),
    seatsTotal: 2,
    pricePerSeatMillimes: 30000,
    cargoCapacityKg: 3000,
    cargoPricePerKgMillimes: 100,
    vehicleType: 'truck',
    vehicleModel: 'Camion 3,5 t (démo)',
    harvest: harvest._id,
    notes: 'Départ le matin. Transport de produits agricoles.',
  });
  const tripWomen = await Trip.create({
    transporter: u.ines._id,
    origin: { governorate: 'sousse', locality: 'Sousse' },
    destination: { governorate: 'monastir', locality: 'Monastir' },
    departureAt: inDays(2),
    seatsTotal: 3,
    pricePerSeatMillimes: 5000,
    womenOnly: true,
    vehicleType: 'car',
    vehicleModel: 'Voiture 5 places (démo)',
  });

  await TripRequest.create([
    {
      trip: tripCargo._id,
      requester: u.salma._id,
      transporter: u.karim._id,
      kind: 'cargo',
      cargoKg: 400,
      cargoDescription: 'Olives de la récolte, en caisses.',
      harvest: harvest._id,
      pickupLocality: 'Sfax',
      message: 'Bonjour, j’aimerais transporter 400 kg d’olives vers Tunis.',
    },
    {
      trip: tripWomen._id,
      requester: u.rim._id,
      transporter: u.ines._id,
      kind: 'passenger',
      seats: 1,
      message: 'Une place, merci.',
    },
  ]);

  await TrustedContact.create({
    owner: u.salma._id,
    name: 'Proche de Salma (démo)',
    phone: '+21600000090',
    relationship: 'family',
  });

  // ---------- Community ----------
  const post1 = await ForumPost.create({
    author: u.salma._id,
    title: 'Quand commencer la récolte des olives ?',
    body: 'Mes olives changent de couleur. Comment savoir si c’est le bon moment pour récolter ?',
    category: 'olive',
    commentCount: 1,
  });
  const post2 = await ForumPost.create({
    author: u.leila._id,
    title: 'Conseils pour le stockage des dattes',
    body: 'Comment conservez-vous vos dattes pour éviter l’humidité ? J’aimerais comparer nos méthodes.',
    category: 'dates',
    commentCount: 2,
  });
  await ForumPost.create({
    author: u.hanen._id,
    title: 'Où vendre mes tapis artisanaux ?',
    body: 'Je cherche des idées pour vendre mes tapis en dehors de mon gouvernorat.',
    category: 'handicrafts',
  });

  await Comment.create({
    post: post1._id,
    author: u.rim._id,
    body: 'Observez la couleur et la fermeté des fruits. En cas de doute, demandez conseil à un technicien agricole de votre région.',
  });
  await Comment.create({
    post: post2._id,
    author: u.nour._id,
    body: 'Merci pour le partage, je suis intéressée par vos dattes.',
  });
  const spamComment = await Comment.create({
    post: post2._id,
    author: u.hanen._id,
    body: 'Offre spéciale !!! Cliquez vite, prix incroyables !!!',
  });

  const likes = [
    { user: u.rim._id, targetType: 'post', target: post1._id },
    { user: u.nour._id, targetType: 'post', target: post1._id },
    { user: u.salma._id, targetType: 'post', target: post2._id },
  ];
  await ForumLike.create(likes);
  for (const like of likes) {
    await ForumPost.updateOne({ _id: like.target }, { $inc: { likeCount: 1 } });
  }

  await ForumReport.create({
    reporter: u.salma._id,
    targetType: 'comment',
    target: spamComment._id,
    post: post2._id,
    reportedUser: u.hanen._id,
    reason: 'spam',
    details: 'Message promotionnel sans rapport avec la discussion.',
  });

  // ---------- Resources ----------
  const resApproved = await AgriculturalResource.create({
    author: u.rim._id,
    title: 'Fiche (démo) : bonnes pratiques d’irrigation de l’olivier',
    description: 'Contenu de démonstration, sans valeur technique. Il sera remplacé par de vraies ressources.',
    category: 'irrigation',
    language: 'fr',
    status: 'approved',
    reviewedBy: u.admin._id,
    reviewedAt: new Date(),
  });
  await AgriculturalResource.create({
    author: u.leila._id,
    title: 'Fiche (démo) : stockage des dattes',
    description: 'Ressource de démonstration en attente de validation par l’administration.',
    category: 'harvest-post-harvest',
    status: 'pending',
  });
  const resRejected = await AgriculturalResource.create({
    author: u.hanen._id,
    title: 'Promotion de mes produits',
    description: 'Texte promotionnel sans contenu agricole, soumis comme ressource.',
    category: 'marketing',
    status: 'rejected',
    reviewedBy: u.admin._id,
    reviewedAt: new Date(),
    rejectionReason: 'Contenu publicitaire, ce n’est pas une ressource agricole.',
  });

  // ---------- Notifications and audit ----------
  await Notification.create([
    {
      user: u.leila._id,
      type: 'order_requested',
      data: { orderCode: orderPending.code },
      link: `/orders/${orderPending._id}`,
    },
    {
      user: u.nour._id,
      type: 'order_updated',
      data: { orderCode: orderDispatched.code, status: 'dispatched' },
      link: `/orders/${orderDispatched._id}`,
    },
    { user: u.rim._id, type: 'resource_approved', data: { title: resApproved.title } },
    {
      user: u.hanen._id,
      type: 'resource_rejected',
      data: { title: resRejected.title },
    },
  ]);

  await AuditLog.create([
    {
      actor: u.admin._id,
      actorRole: 'admin',
      action: 'resource.approve',
      targetType: 'AgriculturalResource',
      targetId: resApproved._id,
      outcome: 'success',
    },
    {
      actor: u.admin._id,
      actorRole: 'admin',
      action: 'resource.reject',
      targetType: 'AgriculturalResource',
      targetId: resRejected._id,
      outcome: 'success',
      details: { reasonCode: 'advertising' },
    },
  ]);

  return u;
}

async function main() {
  if (env.NODE_ENV === 'production') {
    console.error('Refusing to seed demo data when NODE_ENV=production.');
    process.exitCode = 1;
    return;
  }

  const reset = process.argv.includes('--reset');
  await connectDatabase();

  try {
    const existing = await User.countDocuments();
    if (existing > 0 && !reset) {
      console.error(
        'The database already contains users. Run again with --reset to wipe it and reseed (development only).'
      );
      process.exitCode = 1;
      return;
    }
    if (reset) {
      console.log('Wiping all collections...');
      await wipeAllCollections();
    }

    const users = await seed();

    console.log('\nSeed complete. Demo accounts (password for all):', DEMO_PASSWORD);
    for (const user of Object.values(users)) {
      console.log(`  ${user.role.padEnd(12)} ${user.username}`);
    }
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exitCode = 1;
  return disconnectDatabase().catch(() => {});
});