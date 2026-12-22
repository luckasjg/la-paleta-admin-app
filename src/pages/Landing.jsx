import React, { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Clock,
  Coffee,
  GlassWater,
  IceCreamCone,
  Instagram,
  Lock,
  MapPin,
  Phone,
  Sparkles,
  UtensilsCrossed,
  Citrus,
} from 'lucide-react';

const INTERNAL_HOME_PATH = '/dashboard';

function isStandalonePwa() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator?.standalone === true
  );
}

const BRAND_LOGO =
  'https://media.base44.com/images/public/69e078117e2725c0776d724e/649909b33_logoPaletaMesadetrabajo8-111.png';
const HERO_IMAGE =
  'https://media.base44.com/images/public/69e078117e2725c0776d724e/380558b1b_generated_5567da22.jpg';

const INSTAGRAM_URL = 'https://www.instagram.com/lapaletacafe/';
const PHONE_DISPLAY = '+58 424-453-9183';
const PHONE_HREF = 'tel:+584244539183';

const SPECIALTIES = [
  {
    title: 'Gelato Artesanal',
    description:
      'Preparado en pequeños lotes diarios con ingredientes seleccionados, textura sedosa y sabores clásicos, cremosos y de temporada.',
    icon: IceCreamCone,
    accent: 'bg-[#772222]/10 text-[#772222]',
  },
  {
    title: 'Sorbetes Naturales',
    description:
      'Refrescantes y ligeros, elaborados a base de fruta real para disfrutar sabores intensos y sin lácteos en cada cucharada.',
    icon: Citrus,
    accent: 'bg-[#E58A2B]/15 text-[#B45E0C]',
  },
  {
    title: 'Merengadas y Frappuccinos',
    description:
      'Bebidas frías cremosas preparadas al momento para acompañar tu gelato o refrescar la tarde.',
    icon: GlassWater,
    accent: 'bg-[#2E6F5E]/10 text-[#265D4F]',
  },
  {
    title: 'Café',
    description:
      'Café recién preparado, espresso y bebidas calientes o frías para disfrutar en cualquier momento del día.',
    icon: Coffee,
    accent: 'bg-[#5C3A21]/10 text-[#5C3A21]',
  },
];

export default function Landing() {
  const navigate = useNavigate();
  const standalone = isStandalonePwa();

  useEffect(() => {
    if (standalone) {
      navigate(INTERNAL_HOME_PATH, { replace: true });
    }
  }, [standalone, navigate]);

  if (standalone) return null;

  const staffHref = INTERNAL_HOME_PATH;

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF6F1] text-[#241A16] selection:bg-[#772222]/15 selection:text-[#772222]">
      {/* Navegación superior */}
      <header className="sticky top-0 z-30 border-b border-[#E9DFD3]/80 bg-[#FAF6F1]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link to="/" className="flex items-center gap-3 group">
            <img
              src={BRAND_LOGO}
              alt="La Paleta Café"
              className="h-10 w-auto object-contain transition-transform duration-200 group-hover:scale-105"
            />
            <div className="leading-tight">
              <span className="block text-sm font-bold tracking-tight text-[#241A16] sm:text-base">
                La Paleta Café
              </span>
              <span className="block text-[11px] font-medium uppercase tracking-[0.16em] text-[#772222]">
                Gelato &amp; Café
              </span>
            </div>
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-medium text-[#5A4940] md:flex">
            <a href="#productos" className="transition-colors hover:text-[#772222]">
              Especialidades
            </a>
            <a href="#horarios" className="transition-colors hover:text-[#772222]">
              Horarios y Ubicación
            </a>
            <a
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 transition-colors hover:text-[#772222]"
            >
              <Instagram className="h-4 w-4" />
              Instagram
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              to="/menu-movil"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#772222] px-4 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:bg-[#5F1B1B] sm:text-sm"
            >
              <UtensilsCrossed className="h-3.5 w-3.5" />
              <span>Menú Móvil</span>
            </Link>
            <Link
              to={staffHref}
              className="inline-flex items-center gap-1 rounded-full border border-[#DFD3C5] bg-white/70 px-3 py-2 text-xs font-medium text-[#6B5A50] transition-colors hover:border-[#772222]/40 hover:text-[#772222]"
              title="Acceso interno para personal"
            >
              <Lock className="h-3 w-3" />
              <span className="hidden sm:inline">Acceso Staff</span>
              <span className="sm:hidden">Staff</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero principal */}
        <section className="relative overflow-hidden">
          <div
            className="absolute inset-0 bg-cover bg-center"
            style={{ backgroundImage: `url("${HERO_IMAGE}")` }}
            aria-hidden="true"
          />
          <div
            className="absolute inset-0 bg-gradient-to-b from-[#1E1310]/80 via-[#2B1814]/75 to-[#1E1310]/88"
            aria-hidden="true"
          />

          <div className="relative mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24 lg:py-28">
            <div className="mx-auto max-w-3xl text-center">
              <img
                src={BRAND_LOGO}
                alt="Logo La Paleta Café"
                className="mx-auto mb-5 h-24 w-auto object-contain drop-shadow-[0_10px_20px_rgba(0,0,0,0.45)] sm:h-28"
              />

              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#F6D7B0]/30 bg-white/10 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-[#F6D7B0] backdrop-blur-sm">
                <Sparkles className="h-3.5 w-3.5 text-[#F0A23B]" />
                Valencia, Venezuela
              </div>

              <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-[54px] lg:leading-[1.08]">
                La Paleta Café — Gelato &amp; Café
              </h1>

              <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-[#F3E7DC] sm:text-lg">
                Gelato artesanal y café recién preparado en Valles de Camoruco. Cada día elaboramos
                gelatos cremosos, sorbetes de fruta natural, merengadas y café para retirar en
                tienda o pedir desde el móvil.
              </p>

              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row sm:gap-4">
                <Link
                  to="/menu-movil"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#F0A23B] px-7 py-3.5 text-sm font-bold text-[#241A16] shadow-lg shadow-black/25 transition-all hover:-translate-y-0.5 hover:bg-[#F5B153] sm:w-auto sm:text-base"
                >
                  <UtensilsCrossed className="h-4 w-4" />
                  Explorar Menú Móvil
                  <ArrowRight className="h-4 w-4" />
                </Link>

                <a
                  href={INSTAGRAM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-white/30 bg-white/10 px-6 py-3.5 text-sm font-semibold text-white backdrop-blur-sm transition-all hover:bg-white/20 sm:w-auto sm:text-base"
                >
                  <Instagram className="h-4 w-4 text-[#F6D7B0]" />
                  @lapaletacafe
                </a>
              </div>

              <div className="mt-8 inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-2xl border border-white/15 bg-black/25 px-4 py-2.5 text-xs text-[#F3E7DC]/95 backdrop-blur-sm sm:text-sm">
                <Clock className="h-4 w-4 text-[#F0A23B] shrink-0" />
                <span>
                  Lunes a jueves: 3:00 p. m. – 10:00 p. m. · Viernes a domingo: 3:00 p. m. – 11:00 p. m.
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Especialidades / Productos */}
        <section id="productos" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#772222]">
              Hecho con oficio cada día
            </p>
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-[#241A16] sm:text-3xl">
              Nuestras especialidades
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#625249] sm:text-base">
              Gelatos artesanales, sorbetes, merengadas y café recién preparado para disfrutar tus
              tardes y noches en Valencia.
            </p>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {SPECIALTIES.map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.title}
                  className="group rounded-2xl border border-[#E8DDD0] bg-[#FFFDFB] p-6 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-[#D9C7B4] hover:shadow-md"
                >
                  <div
                    className={`mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl ${item.accent}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="text-base font-bold text-[#241A16]">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#625249]">{item.description}</p>
                </article>
              );
            })}
          </div>

          {/* Llamado directo al Menú Móvil */}
          <div className="mt-10 rounded-3xl border border-[#E5D6C5] bg-gradient-to-r from-[#772222] via-[#681D1D] to-[#4A1715] p-6 text-white shadow-md sm:p-8">
            <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
              <div className="max-w-xl">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#F6D7B0]">
                  Sabores del día en tiempo real
                </p>
                <h3 className="mt-1.5 text-xl font-bold sm:text-2xl">
                  Consulta nuestra vitrina y ordena desde el Menú Móvil
                </h3>
                <p className="mt-2 text-sm text-[#F3E7DC]/90">
                  Revisa los sabores disponibles hoy en vitrina, elige tus formatos favoritos y arma
                  tu pedido para retirar en tienda o pedir por delivery.
                </p>
              </div>
              <Link
                to="/menu-movil"
                className="inline-flex shrink-0 items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-bold text-[#772222] shadow-sm transition-all hover:bg-[#FAF6F1]"
              >
                Abrir Menú Móvil
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </section>

        {/* Horarios, Ubicación y Contacto */}
        <section
          id="horarios"
          className="border-t border-[#E8DDD0] bg-[#F4ECE3]/70 py-16 sm:py-20"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Tarjeta de horarios */}
              <div className="rounded-2xl border border-[#E4D7C8] bg-[#FFFDFB] p-6 shadow-sm sm:p-8">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#772222]/10 text-[#772222]">
                    <Clock className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-[#241A16] sm:text-xl">
                      Horario de atención
                    </h2>
                    <p className="text-xs text-[#6B5A50]">Abiertos todos los días en Valencia</p>
                  </div>
                </div>

                <div className="mt-6 space-y-3">
                  <div className="flex flex-col justify-between gap-1 rounded-xl border border-[#EFE5DA] bg-[#FAF6F1] px-4 py-3.5 sm:flex-row sm:items-center">
                    <span className="text-sm font-semibold text-[#241A16]">Lunes a jueves</span>
                    <span className="font-mono text-sm font-bold text-[#772222]">
                      3:00 p. m. – 10:00 p. m.
                    </span>
                  </div>
                  <div className="flex flex-col justify-between gap-1 rounded-xl border border-[#EFE5DA] bg-[#FAF6F1] px-4 py-3.5 sm:flex-row sm:items-center">
                    <span className="text-sm font-semibold text-[#241A16]">Viernes a domingo</span>
                    <span className="font-mono text-sm font-bold text-[#772222]">
                      3:00 p. m. – 11:00 p. m.
                    </span>
                  </div>
                </div>

                <p className="mt-4 text-xs text-[#6B5A50]">
                  Lunes a jueves: 3:00 p. m. – 10:00 p. m. · Viernes a domingo: 3:00 p. m. – 11:00 p. m.
                </p>
              </div>

              {/* Tarjeta de ubicación y contacto */}
              <div className="rounded-2xl border border-[#E4D7C8] bg-[#FFFDFB] p-6 shadow-sm sm:p-8">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#E58A2B]/15 text-[#B45E0C]">
                    <MapPin className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-[#241A16] sm:text-xl">
                      Ubicación y contacto
                    </h2>
                    <p className="text-xs text-[#6B5A50]">Valles de Camoruco, Valencia</p>
                  </div>
                </div>

                <div className="mt-6 space-y-4 text-sm text-[#4C3E36]">
                  <div className="flex items-start gap-3">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#772222]" />
                    <p className="leading-relaxed">
                      C.C. y Profesional &quot;Reda Building&quot;, Torre B, Segunda Etapa, Nivel
                      Planta Baja, Local TB-PB-L2, Urb. Valles de Camoruco, Valencia, Carabobo,
                      Venezuela.
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <Phone className="h-4 w-4 shrink-0 text-[#772222]" />
                    <p>
                      Atención al cliente:{' '}
                      <a
                        href={PHONE_HREF}
                        className="font-semibold text-[#772222] underline-offset-2 hover:underline"
                      >
                        {PHONE_DISPLAY}
                      </a>
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <Instagram className="h-4 w-4 shrink-0 text-[#772222]" />
                    <p>
                      Síguenos en Instagram:{' '}
                      <a
                        href={INSTAGRAM_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-[#772222] underline-offset-2 hover:underline"
                      >
                        @lapaletacafe
                      </a>
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Pie de página legal obligatorio */}
      <footer className="border-t border-[#3B2B25] bg-[#211714] text-[#E9DDD2]">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
          <div className="flex flex-col justify-between gap-8 border-b border-white/10 pb-8 md:flex-row md:items-start">
            <div className="space-y-3 max-w-2xl">
              <div className="flex items-center gap-3">
                <img
                  src={BRAND_LOGO}
                  alt="La Paleta Café"
                  className="h-10 w-auto object-contain"
                />
                <div>
                  <p className="text-sm font-bold text-white">La Paleta Café — Gelato &amp; Café</p>
                  <p className="text-xs text-[#CBBAA9]">
                    Lunes a jueves: 3:00 p. m. – 10:00 p. m. · Viernes a domingo: 3:00 p. m. – 11:00 p. m.
                  </p>
                </div>
              </div>

              <div className="space-y-1.5 pt-2 text-xs leading-relaxed text-[#D8C8B9]">
                <p className="font-semibold text-white">
                  La Paleta Café es un nombre comercial de ALIMENTOS SMH 9, C.A
                </p>
                <p>RIF: J-50478628-4</p>
                <p>
                  Dirección fiscal: Calle 122, Número Cívico 119-60, C.C. y Profesional &quot;Reda
                  Building&quot;, Torre B, Segunda Etapa, Nivel Planta Baja, Local TB-PB-L2, Urb.
                  Valles de Camoruco, Valencia, Carabobo, Zona Postal 2001, Venezuela
                </p>
                <p>
                  Atención al cliente:{' '}
                  <a
                    href={PHONE_HREF}
                    className="font-medium text-[#F6D7B0] underline-offset-2 hover:underline"
                  >
                    +58 424-453-9183
                  </a>
                </p>
              </div>
            </div>

            <div className="flex flex-col items-start gap-2.5 text-xs md:items-end">
              <Link
                to="/menu-movil"
                className="font-medium text-[#F6D7B0] transition-colors hover:text-white"
              >
                Menú Móvil
              </Link>
              <a
                href={INSTAGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[#D8C8B9] transition-colors hover:text-white"
              >
                <Instagram className="h-3.5 w-3.5" />
                Instagram (@lapaletacafe)
              </a>
              <Link
                to={staffHref}
                className="mt-1 inline-flex items-center gap-1.5 text-[#A99584] transition-colors hover:text-[#F6D7B0]"
              >
                <Lock className="h-3 w-3" />
                Acceso Staff
              </Link>
            </div>
          </div>

          <div className="pt-5 flex flex-col gap-2 text-[11px] text-[#A99584] sm:flex-row sm:items-center sm:justify-between">
            <p>© {new Date().getFullYear()} La Paleta Café · ALIMENTOS SMH 9, C.A</p>
            <p>Valencia, Estado Carabobo, Venezuela</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
