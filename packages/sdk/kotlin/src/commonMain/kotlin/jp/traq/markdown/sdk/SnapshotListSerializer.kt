package jp.traq.markdown.sdk

import jp.traq.markdown.core.SnapshotList
import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder

class SnapshotListSerializer<T>(
    element: KSerializer<T>,
) : KSerializer<SnapshotList<T>> {
    private val list = ListSerializer(element)
    override val descriptor = list.descriptor

    override fun deserialize(decoder: Decoder): SnapshotList<T> = SnapshotList.copyOf(list.deserialize(decoder))

    override fun serialize(
        encoder: Encoder,
        value: SnapshotList<T>,
    ) = list.serialize(encoder, value)
}
