package com.callstack.otel.core

import com.margelo.nitro.callstack.otel.AttrValue
import com.margelo.nitro.callstack.otel.SeamAttribute
import com.margelo.nitro.callstack.otel.Variant_Boolean_BooleanArray_Array_String__DoubleArray_String_Double as SeamBody
import io.opentelemetry.api.common.AttributeKey
import io.opentelemetry.api.common.AttributeType
import io.opentelemetry.api.common.Attributes
import io.opentelemetry.api.common.Value

private fun isLong(v: Double) = v == Math.rint(v) && v >= -9.223372036854775807E18 && v < 9.223372036854775807E18

fun attributesOf(list: Array<SeamAttribute>): Attributes {
  val b = Attributes.builder()
  for (a in list) {
    val k = a.key
    when (val v = a.value) {
      is AttrValue.Fifth -> b.put(k, v.value)
      is AttrValue.First -> b.put(k, v.value)
      is AttrValue.Sixth -> if (isLong(v.value)) b.put(k, v.value.toLong()) else b.put(k, v.value)
      is AttrValue.Third -> b.put(AttributeKey.stringArrayKey(k), v.value.toList())
      is AttrValue.Second -> b.put(AttributeKey.booleanArrayKey(k), v.value.toList())
      is AttrValue.Fourth ->
        if (v.value.all(::isLong)) b.put(AttributeKey.longArrayKey(k), v.value.map { it.toLong() })
        else b.put(AttributeKey.doubleArrayKey(k), v.value.toList())
    }
  }
  return b.build()
}

fun bodyOf(v: SeamBody): Value<*> = when (v) {
  is SeamBody.Fifth -> Value.of(v.value)
  is SeamBody.First -> Value.of(v.value)
  is SeamBody.Sixth -> if (isLong(v.value)) Value.of(v.value.toLong()) else Value.of(v.value)
  is SeamBody.Third -> Value.of(v.value.map { Value.of(it) as Value<*> })
  is SeamBody.Second -> Value.of(v.value.map { Value.of(it) as Value<*> })
  is SeamBody.Fourth ->
    Value.of(if (v.value.all(::isLong)) v.value.map { Value.of(it.toLong()) as Value<*> } else v.value.map { Value.of(it) as Value<*> })
}

@Suppress("UNCHECKED_CAST")
private fun seamValue(type: AttributeType, v: Any): AttrValue? = when (type) {
  AttributeType.STRING -> AttrValue.Fifth(v as String)
  AttributeType.BOOLEAN -> AttrValue.First(v as Boolean)
  AttributeType.LONG -> AttrValue.Sixth((v as Long).toDouble())
  AttributeType.DOUBLE -> AttrValue.Sixth(v as Double)
  AttributeType.STRING_ARRAY -> AttrValue.Third((v as List<String>).toTypedArray())
  AttributeType.BOOLEAN_ARRAY -> AttrValue.Second((v as List<Boolean>).toBooleanArray())
  AttributeType.LONG_ARRAY -> AttrValue.Fourth((v as List<Long>).map { it.toDouble() }.toDoubleArray())
  AttributeType.DOUBLE_ARRAY -> AttrValue.Fourth((v as List<Double>).toDoubleArray())
  else -> null
}

fun seamAttributesOf(attributes: Attributes): Array<SeamAttribute> =
  attributes.asMap().mapNotNull { (k, v) -> seamValue(k.type, v)?.let { SeamAttribute(k.key, it) } }.toTypedArray()

fun epochNanos(t: DoubleArray): Long = t.getOrElse(0) { 0.0 }.toLong() * 1_000_000_000L + t.getOrElse(1) { 0.0 }.toLong()
