import { Check, Minus, X } from "lucide-react";
import { COMPARISON_COLUMNS, COMPARISON_GROUPS, type ComparisonCell } from "@/lib/marketing/plan-comparison";

function Cell({ cell }: { cell: ComparisonCell }) {
  if (cell === "yes") {
    return (
      <span className="inline-flex items-center justify-center">
        <Check className="w-5 h-5 text-[#0d9488]" aria-hidden="true" />
        <span className="sr-only">Termasuk</span>
      </span>
    );
  }
  if (cell === "no") {
    return (
      <span className="inline-flex items-center justify-center">
        <X className="w-5 h-5 text-gray-400" aria-hidden="true" />
        <span className="sr-only">Tidak tersedia</span>
      </span>
    );
  }
  if (cell === "none") {
    return (
      <span className="inline-flex items-center justify-center">
        <Minus className="w-4 h-4 text-gray-300" aria-hidden="true" />
        <span className="sr-only">Tidak ada tambahan berbayar</span>
      </span>
    );
  }
  return (
    <span className="block">
      <span className="block text-gray-900">{cell.text}</span>
      {cell.note && <span className="block text-xs text-gray-600 mt-0.5">{cell.note}</span>}
    </span>
  );
}

/** Tabel perbandingan Mode coba, Paket Gratis, dan layanan tambahan. Data di lib/marketing/plan-comparison.ts. */
export function PlanComparison({ onRegister, registerLabel }: { onRegister: () => void; registerLabel: string }) {
  return (
    <section
      id="bandingkan"
      aria-labelledby="bandingkan-judul"
      className="py-16 md:py-24 px-4 sm:px-6 lg:px-8 bg-linear-to-br from-gray-50 to-white"
    >
      <div className="max-w-5xl mx-auto">
        <div className="text-center space-y-3 mb-10">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-[#0d9488]">Bandingkan</p>
          <h2 id="bandingkan-judul" className="text-3xl md:text-4xl text-gray-900 text-balance">
            Apa yang gratis, apa yang berbayar
          </h2>
          <p className="text-lg text-gray-600 max-w-3xl mx-auto">
            Tanda centang berarti sudah termasuk. Angka menunjukkan batasnya. Kolom kanan hanya perlu dibaca bila desa
            membutuhkan layanan tambahan.
          </p>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-sm">
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <caption className="sr-only">Perbandingan Mode coba, Paket Gratis, dan layanan tambahan berbayar</caption>
            <thead>
              <tr className="border-b border-gray-200">
                <th scope="col" className="sticky left-0 z-10 bg-white w-[34%] p-4 text-left font-normal text-gray-500">
                  Fitur
                </th>
                {COMPARISON_COLUMNS.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className={`p-4 text-left align-top font-normal ${col.key === "free" ? "bg-[#0d9488]/5" : ""}`}
                  >
                    <span className="block text-base text-gray-900">{col.name}</span>
                    <span className="block text-xs text-gray-600 mt-0.5">{col.caption}</span>
                    <span className="block text-gray-900 tabular-nums mt-2">{col.price}</span>
                    {col.key === "free" && (
                      <button
                        type="button"
                        onClick={onRegister}
                        className="mt-3 w-full rounded-lg bg-linear-to-r from-[#0d9488] to-[#0f766e] px-3 py-2 text-white text-sm hover:shadow-lg transition-shadow cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0d9488]"
                      >
                        {registerLabel}
                      </button>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            {COMPARISON_GROUPS.map((group) => (
              <tbody key={group.title}>
                <tr>
                  <th
                    scope="colgroup"
                    colSpan={4}
                    className="sticky left-0 bg-gray-50 px-4 py-2 text-left text-xs font-semibold uppercase tracking-wider text-gray-600"
                  >
                    {group.title}
                  </th>
                </tr>
                {group.rows.map((row) => (
                  <tr key={row.label} className="border-t border-gray-100">
                    <th scope="row" className="sticky left-0 z-10 bg-white p-4 text-left font-normal text-gray-900 align-top">
                      {row.label}
                      {row.hint && <span className="block text-xs text-gray-600 mt-0.5">{row.hint}</span>}
                    </th>
                    <td className="p-4 align-top">
                      <Cell cell={row.trial} />
                    </td>
                    <td className="p-4 align-top bg-[#0d9488]/5">
                      <Cell cell={row.free} />
                    </td>
                    <td className="p-4 align-top">
                      <Cell cell={row.paid} />
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>

        <p className="mt-4 text-sm text-gray-600">
          Desa yang sudah membayar Paket Lengkap atau paket lama tetap memakai paketnya sampai masa berlaku habis, lalu
          pindah ke Paket Gratis tanpa kehilangan data.
        </p>
      </div>
    </section>
  );
}
