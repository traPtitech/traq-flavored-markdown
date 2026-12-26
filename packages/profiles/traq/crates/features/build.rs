#[cfg(feature = "syntax")]
fn main() {
    markdown_profile_recipes::Recipe::commonmark()
        .extend(include_str!("../../recipes/v1.json"))
        .write("v1.json");

    markdown_profile_recipes::Order::standard()
        .extend(include_str!("../../recipes/order-v1.json"))
        .write("order-v1.json");
}

#[cfg(not(feature = "syntax"))]
fn main() {}
