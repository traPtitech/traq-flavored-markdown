//! Node, payload and wire type macros for the public declarations and parser APIs.
#![forbid(unsafe_code)]
use proc_macro::TokenStream;
use proc_macro_crate::{FoundCrate, crate_name};
use quote::quote;
use syn::{DeriveInput, GenericParam, LitStr, parse_macro_input, parse_quote};
mod payload;

/// Derive field accounting and native/schema constraints for a node payload.
#[proc_macro_attribute]
pub fn node(arguments: TokenStream, input: TokenStream) -> TokenStream {
    let options = parse_macro_input!(arguments as payload::NodeOptions);
    let input = parse_macro_input!(input as DeriveInput);

    payload::expand(input, Some(options))
        .unwrap_or_else(syn::Error::into_compile_error)
        .into()
}

/// Derive field accounting and native/schema constraints for nested payload data.
#[proc_macro_attribute]
pub fn payload(arguments: TokenStream, input: TokenStream) -> TokenStream {
    if !arguments.is_empty() {
        return syn::Error::new(proc_macro2::Span::call_site(), "payload takes no arguments")
            .into_compile_error()
            .into();
    }

    let input = parse_macro_input!(input as DeriveInput);

    payload::expand(input, None)
        .unwrap_or_else(syn::Error::into_compile_error)
        .into()
}

/// Define a wire-transparent newtype whose constructor and deserializer enforce its constraint.
#[proc_macro_attribute]
pub fn constrained(arguments: TokenStream, input: TokenStream) -> TokenStream {
    let input = parse_macro_input!(input as DeriveInput);

    payload::constrained(input, arguments.into())
        .unwrap_or_else(syn::Error::into_compile_error)
        .into()
}

#[proc_macro_derive(WireTypeKey, attributes(wire_type))]
pub fn wire_type(input: TokenStream) -> TokenStream {
    let input = parse_macro_input!(input as DeriveInput);

    expand(input)
        .unwrap_or_else(syn::Error::into_compile_error)
        .into()
}

fn dependency(package: &str) -> Result<syn::Ident, proc_macro_crate::Error> {
    let name = match crate_name(package)? {
        FoundCrate::Itself => package.replace('-', "_"),
        FoundCrate::Name(name) => name,
    };

    Ok(syn::Ident::new(&name, proc_macro2::Span::call_site()))
}

// A syntax plugin can import the node API through its parser dependency alone.
fn node_api(package: &str, item: &syn::Ident) -> syn::Result<proc_macro2::TokenStream> {
    if let Ok(direct) = dependency(package) {
        return Ok(quote!(::#direct));
    }

    let parser = dependency("markdown-parser").map_err(|error| {
        syn::Error::new_spanned(
            item,
            format!("expected {package} or markdown-parser: {error}"),
        )
    })?;

    Ok(quote!(::#parser::nodes))
}

fn expand(input: DeriveInput) -> syn::Result<proc_macro2::TokenStream> {
    let name = &input.ident;
    let path = node_api("markdown-definitions", name)?;
    let mut key: Option<LitStr> = None;

    for attribute in &input.attrs {
        if !attribute.path().is_ident("wire_type") {
            continue;
        }

        attribute.parse_nested_meta(|meta| {
            if !meta.path.is_ident("key") {
                return Err(meta.error("expected wire_type(key = \"stable.kind\")"));
            }

            let value: LitStr = meta.value()?.parse()?;
            if value.value().is_empty() {
                return Err(meta.error("node type key cannot be empty"));
            }

            if key.replace(value).is_some() {
                return Err(meta.error("duplicate node type key"));
            }

            Ok(())
        })?;
    }

    let key = key.ok_or_else(|| {
        syn::Error::new_spanned(
            name,
            "WireTypeKey requires #[wire_type(key = \"stable.kind\")]",
        )
    })?;

    let base = quote!(#key);

    let arguments: Vec<_> = input
        .generics
        .params
        .iter()
        .filter_map(|parameter| generic_argument(parameter, &path))
        .collect();

    let body = if arguments.is_empty() {
        quote!(::std::string::String::from(#base))
    } else {
        // Length framing keeps const characters and nested arguments unambiguous.
        quote! {
            let arguments = [#(#arguments),*];
            let mut key = ::std::string::String::from(#base);
            key.push('<');

            for (index, argument) in arguments.iter().enumerate() {
                if index != 0 { key.push(','); }
                key.push_str(&::std::format!("{}:{}", argument.len(), argument));
            }

            key.push('>');
            key
        }
    };

    let mut generics = input.generics.clone();

    for parameter in generics.type_params_mut() {
        parameter.bounds.push(parse_quote!(#path::WireTypeKey));
    }

    let (implementation, arguments_type, clause) = generics.split_for_impl();

    Ok(quote! {
        impl #implementation #path::WireTypeKey for #name #arguments_type #clause {
            fn wire_key() -> ::std::string::String { #body }
        }
    })
}

fn generic_argument(
    parameter: &GenericParam,
    path: &proc_macro2::TokenStream,
) -> Option<proc_macro2::TokenStream> {
    match parameter {
        GenericParam::Type(parameter) => {
            let ty = &parameter.ident;
            Some(quote!(<#ty as #path::WireTypeKey>::wire_key()))
        }

        GenericParam::Const(parameter) => {
            let value = &parameter.ident;

            Some(quote!(::std::string::ToString::to_string(&#value)
                .chars().flat_map(::core::primitive::char::escape_default).collect::<::std::string::String>()))
        }

        GenericParam::Lifetime(_) => None,
    }
}
