use proc_macro2::TokenStream;
use quote::quote;
use syn::{Data, DeriveInput, Fields, parse_quote};

pub fn constrained(mut item: DeriveInput, bounds: TokenStream) -> syn::Result<TokenStream> {
    let name = item.ident.clone();
    let invalid = || {
        syn::Error::new_spanned(
            &name,
            "expected a concrete tuple struct with one private field",
        )
    };

    let Data::Struct(data) = &mut item.data else {
        return Err(invalid());
    };

    let Fields::Unnamed(fields) = &mut data.fields else {
        return Err(invalid());
    };

    if !item.generics.params.is_empty()
        || fields.unnamed.len() != 1
        || !matches!(fields.unnamed[0].vis, syn::Visibility::Inherited)
    {
        return Err(invalid());
    }

    if bounds.is_empty() {
        return Err(syn::Error::new_spanned(
            &name,
            "expected a range or length constraint",
        ));
    }

    let ast = crate::node_api("markdown-ast", &name)?;
    let field = &mut fields.unnamed[0];
    let inner = field.ty.clone();
    field.attrs.push(parse_quote!(#[constraint(#bounds)]));
    item.attrs.push(parse_quote!(#[derive(::serde::Serialize)]));
    item.attrs.push(parse_quote!(#[cfg_attr(feature = "contracts", derive(::schemars::JsonSchema), schemars(inline))]));

    let payload = super::expand_with_api(item, None, &ast)?;

    Ok(quote! {
        #payload

        impl ::core::convert::TryFrom<#inner> for #name {
            type Error = #ast::PayloadError;

            fn try_from(value: #inner) -> ::core::result::Result<Self, Self::Error> {
                let checked = Self(value);
                #ast::PayloadFields::validate_fields(&checked)?;
                Ok(checked)
            }
        }

        impl<'de> ::serde::Deserialize<'de> for #name {
            fn deserialize<D: ::serde::Deserializer<'de>>(deserializer: D) -> ::core::result::Result<Self, D::Error> {
                let value = <#inner as ::serde::Deserialize>::deserialize(deserializer)?;
                <Self as ::core::convert::TryFrom<#inner>>::try_from(value).map_err(::serde::de::Error::custom)
            }
        }

        impl #name {
            pub fn as_inner(&self) -> &#inner { &self.0 }
            pub fn into_inner(self) -> #inner { self.0 }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unchecked_or_ambiguous_constructors() {
        for item in [
            parse_quote!(
                struct Value(pub u8);
            ),
            parse_quote!(
                struct Value(pub(crate) u8);
            ),
            parse_quote!(
                struct Value<T>(T);
            ),
            parse_quote!(
                struct Value(u8, u8);
            ),
            parse_quote!(
                struct Value {
                    value: u8,
                }
            ),
            parse_quote!(
                enum Value {
                    A,
                }
            ),
        ] {
            assert!(constrained(item, quote!(range(min = 1))).is_err());
        }

        assert!(
            constrained(
                parse_quote!(
                    struct Value(u8);
                ),
                quote!()
            )
            .is_err()
        );
    }
}
