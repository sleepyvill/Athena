"""Listen on a Raspberry Pi with an LED connected via an appropriate resistor to BCM 17."""
import os

from gpiozero import LED
import paho.mqtt.client as mqtt

light = LED(17)
topic = os.getenv("MQTT_TOPIC", "athena/lamp/set")


def on_connect(client, userdata, flags, reason_code, properties):
    if not reason_code.is_failure:
        client.subscribe(topic, qos=1)


def on_message(client, userdata, message):
    if message.topic != topic or message.retain:
        return
    if message.payload == b"ON":
        light.on()
    elif message.payload == b"OFF":
        light.off()


client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
client.tls_set()
client.username_pw_set(os.environ["MQTT_USER"], os.environ["MQTT_PASSWORD"])
client.on_message = on_message
client.on_connect = on_connect
client.connect(os.environ["MQTT_HOST"], 8883)
client.loop_forever()
