import sys

from generate_gemini_review import main


BATCHES = {
    "french-provencale-review": (
        ("fr", "poulet-provencale-menu", "Poulet à la Provençale", "Show sautéed chicken breast tenderloins with sliced garlic, leeks, tomatoes and visibly small caper buds in a light white wine pan sauce. The restaurant's recipe contains no olives. Plate just those ingredients, without extra garnish or side dishes."),
    ),
    "french-remaining-a": (
        ("fr", "soupe-oignon", "Soupe à l’Oignon", "Show French onion soup in a small crock, caramelised onion broth beneath a slice of toast topped with melted, lightly browned Swiss cheese."),
        ("fr", "salade-douce-amere", "Salade Douce et Amère", "Show a mixed field-green salad tossed with thin folds of prosciutto, small sun-dried cherries and cassis vinaigrette."),
        ("fr", "salade-epinards", "Salade d’Épinards", "Show spinach and romaine, small Belgian endive leaves filled with goat cheese, halved grapes and walnuts, lightly dressed with Champagne vinaigrette."),
        ("fr", "salade-caesar", "Salade Caesar", "Show romaine lettuce dressed with Caesar dressing, toasted croutons and grated Parmesan. No chicken or other added protein."),
        ("fr", "moules-frites", "Moules Marinières ou à la Crème avec Pommes Frites", "Show open black mussels in garlic-wine sauce and a clearly visible side of French fries. Depict the classic without-cream option."),
        ("fr", "poulet-provencale", "Poulet à la Provençale", "Show sautéed chicken breast tenderloins with garlic, leeks, tomatoes, capers and olives in a light white wine pan sauce."),
        ("fr", "saint-jacques-gingembre-citron-vert", "Saint-Jacques Sauce Gingembre et Citron Vert", "Show pan-seared sea scallop medallions with browned tops and a ginger-lime pan sauce. The plate contains scallops, with no lobster, shell halves or lemongrass."),
        ("fr", "saumon-endives", "Saumon Sauce Endives", "Show a sautéed salmon fillet with tender sliced Belgian endive and a white wine, shallot, lemon and butter sauce."),
    ),
    "french-remaining-b": (
        ("fr", "bar-beurre-blanc-crabe", "Bar au Beurre Blanc et Crabe", "Show roasted sea bass with a white butter sauce and visible pieces of crab meat. Use a pale beurre blanc without fruit or red sauce."),
        ("fr", "truite-amandes", "Truite aux Amandes", "Show sautéed trout with browned butter and toasted sliced almonds."),
        ("fr", "magret-canard-cerises", "Magret de Canard Sauce Cerises", "Show sliced roasted duck breast with crisp skin, sun-dried cherries and a glossy port wine demi-glace."),
        ("fr", "filet-porc-normande", "Filet de Porc Sauce Normande", "Show sautéed pork tenderloin medallions with apple slices and a brandy cream sauce."),
        ("fr", "ris-veau-reine", "Ris de Veau à la Reine", "Show sautéed veal sweetbreads with mushrooms, garlic and bits of ham in Madeira sauce, garnished with a small piece of puff pastry."),
        ("fr", "carre-agneau", "Carré d’Agneau", "Show roasted bone-in rack of lamb with roasted garlic and rosemary demi-glace and a visible serving of pale green flageolet beans."),
        ("fr", "filet-boeuf-poivre", "Filet de Boeuf Sauce au Poivre", "Show grilled filet mignon with a rich black peppercorn and brandy cream sauce and visible cracked black pepper."),
        ("fr", "filet-boeuf-morilles", "Filet de Boeuf aux Morilles", "Show grilled filet mignon with distinct honeycombed morel mushrooms in a brandy cream sauce."),
    ),
}


if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in BATCHES:
        raise SystemExit("Select french-remaining-a or french-remaining-b.")
    raise SystemExit(main(BATCHES[sys.argv[1]]))
