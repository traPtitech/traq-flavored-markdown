fn main() {
    #[cfg(feature = "syntax")]
    markdown_profile_recipes::Order::standard()
        .extend(include_str!("../../recipes/order-v1.json"))
        .write("order-v1.json");
}
