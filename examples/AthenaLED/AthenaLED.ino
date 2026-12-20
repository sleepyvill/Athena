// For Arduino boards with an onboard LED. Select 9600 baud, ON and OFF in Athena.
// An Arduino Uno can reset when the USB port opens, so use this for a demo LED only.
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(9600);
}
void loop() {
  if (Serial.available()) {
    String command = Serial.readStringUntil('\n');
    command.trim();
    if (command == "ON") digitalWrite(LED_BUILTIN, HIGH);
    if (command == "OFF") digitalWrite(LED_BUILTIN, LOW);
  }
}
