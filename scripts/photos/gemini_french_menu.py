from generate_gemini_review import main


DISHES = (
    ("fr", "pate-maison", "Pâté Maison", "A slice of rustic French country pork pâté served with small cornichons on a bistro plate."),
    ("fr", "crepe-chevre", "Crêpe au Fromage de Chèvre", "A thin folded savory crêpe with goat cheese, spinach and sliced prosciutto, finished with a red brandy cream sauce."),
    ("fr", "crepe-brie", "Crêpe au Fromage de Brie", "A fine folded crêpe filled with soft melted Brie, covered in a light béchamel and gratinated Swiss cheese with browned spots."),
    ("fr", "crevettes-boursin", "Crevettes Sauce Boursin", "Whole sautéed shrimp tossed with sun-dried tomatoes, corn and leeks in a pale, garlic-and-herb Boursin cream sauce."),
    ("fr", "portabella-quatre-fromages", "Champignon Portabella au Quatre Fromages", "One large grilled portabella cap visibly stuffed with melted Swiss, Brie and Parmesan, with blue cheese beurre blanc around it."),
    ("fr", "moules-marinieres", "Moules Marinières", "An appetizer bowl of open black mussels in a clear garlic-wine broth with parsley, with no fries or other side. Use the classic marinière preparation."),
    ("fr", "escargots-bourguignon", "Escargots Bourguignon", "A round French escargot dish holding six snail shells filled with melted garlic-parsley butter."),
    ("fr", "saumon-fume", "Saumon Fumé", "Thin cold-smoked salmon slices, with field greens, capers and finely cut shallots."),
    ("fr", "bruschetta-flageolets", "Bruschetta de Flageolets", "Grilled bread topped with visibly mashed pale green flageolet beans, a little tomato, thyme and a light balsamic drizzle."),
    ("fr", "poulet-au-porto", "Poulet au Porto", "Sautéed chicken breast tenderloins in a cream sauce with sliced mushrooms and white port, on a simple French bistro plate."),
)


if __name__ == "__main__":
    raise SystemExit(main(DISHES))
